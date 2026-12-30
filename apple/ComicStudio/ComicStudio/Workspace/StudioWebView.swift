import AVFoundation
import Network
import SwiftUI
import UIKit
import WebKit

/// The SwiftUI face of a studio web view. SwiftUI makes and drops this view as it likes; it only ever puts the
/// controller's one `WKWebView` in a plain container. The web view, its page and its history belong to the controller,
/// so nothing here makes a second web view or reloads the page.
struct StudioWebView: UIViewRepresentable {
    let controller: StudioWebController
    /// Changes when the controller starts over with a new web view, so SwiftUI puts that one in the container.
    var webViewNumber = 0
    /// Where a comic's reader or share link from the Studio goes. Nil, or false for a link it does not take, shows the
    /// link in an in-app Safari sheet.
    var onOpenPublication: ((URL) -> Bool)?
    /// Whose Back a swipe from the left edge and VoiceOver's escape gesture run; nil for a web view without either.
    var session: StudioSession?
    /// Moves the workspace the view is in with the finger.
    var swipe: WorkspaceSwipe?
    /// The app's own words stand over the page.
    var isCovered = false
    /// SwiftUI is done with this view.
    var onRelease: (() -> Void)?

    func makeUIView(context: Context) -> StudioWebContainer {
        let container = StudioWebContainer()
        container.hold(controller.webView)
        return container
    }

    func updateUIView(_ container: StudioWebContainer, context: Context) {
        container.hold(controller.webView)
        container.session = session
        container.swipe = swipe
        container.isCovered = isCovered
        container.onRelease = onRelease
        controller.onOpenPublication = onOpenPublication
        controller.openURL = context.environment.openURL
    }

    static func dismantleUIView(_ container: StudioWebContainer, coordinator: Void) {
        container.onRelease?()
    }
}

/// Drives one web view for a `WebStudioDestination` with nothing of a browser around it (R77, R91, D8):
/// - every navigation goes through `StudioNavigationPolicy` (a tapped page outside DreamStream in an in-app Safari sheet,
///   a top-up page opened in a new window to Safari on the United States storefront and silently nowhere else, a tapped
///   Mail, Phone or Messages link outside the app, a comic's reader link to `onOpenPublication`; a script, a form or a
///   redirect never takes the page off the site), with no alert or "Open …?" confirmation; a file the Studio's page saves
///   goes to the session (`StudioDownloads`);
/// - the page's `alert`, `confirm` and `prompt` are native alerts from the topmost presented controller (`WebUIPanels`);
/// - no back-forward swipe and no link previews; the view is see-through until its page has loaded, so whatever is
///   behind it (paper, the workspace's placeholder) shows instead of a white flash, and paper under the page. The
///   Studio's page stays hidden a little longer, until its own header is there (`StudioReveal`), and then fades in;
/// - a page that does not load, that nobody answers for, or whose process the system ended, comes back quietly at the
///   same place when it can (`StudioRecovery`); only a true failure shows a calm line and Try again;
/// - camera and microphone only for the Studio's own main frame, after the system permission (no WebKit prompt);
/// - a publication (the reader's original layout) keeps no website data and stays on its `/c/<slug>` pages.
@MainActor
final class StudioWebController: NSObject, ObservableObject {
    let destination: WebStudioDestination
    @Published private(set) var loading = true
    @Published private(set) var failure: StudioRecovery.Failure?
    /// Whether the page is there to use; until then the web view is see-through.
    @Published private(set) var painted = false
    /// The Studio's place asked for last, with the words it starts with: a page's own address loses those as soon as the
    /// Studio has read them. Holds a person's own words: never log it.
    @Published private(set) var opening: StudioPath?
    /// The page that was on screen is hidden while another place loads.
    @Published private(set) var isPutAside = false {
        didSet { if isPutAside != oldValue { onPutAside?(isPutAside) } }
    }
    @Published private(set) var webViewNumber = 0
    /// Counts the times the person asked for the page on its way: each is a wait of its own.
    @Published private(set) var asks = 0
    /// The page outside DreamStream shown in an in-app Safari sheet, if any.
    @Published var safariLink: SafariSheet.Link?
    /// Set by `StudioWebView` from its owner.
    var onOpenPublication: ((URL) -> Bool)?
    /// The environment's `openURL`, set by `StudioWebView`; the system's when unset.
    var openURL: OpenURLAction?
    /// The session's hooks: adds the bridge to a new web view, and hears that another page took over (or that none is
    /// there any more), that the page is hidden or back, and where the Studio is or is going.
    var configure: ((WKUserContentController) -> Void)?
    var onPageChange: (() -> Void)?
    var onPutAside: ((Bool) -> Void)?
    var onAddressChange: ((URL?) -> Void)?
    /// Takes a file the page asked to save (`StudioDownloads`). Without anybody to take it, it is dropped.
    var onDownload: ((WKDownload) -> Void)?
    /// Whether anyone sees the page. A page that ended while nobody did comes back when they look again, and one that is
    /// still on its way gets its whole time from then on.
    var isShown = true {
        didSet {
            guard isShown != oldValue else { return }
            if isShown, needsReload || (started && !painted && failure == nil) {
                recovery.cameBack(at: Date())
                asks += 1
            }
            if isShown, needsReload { reloadQuietly() } else { watchLoad() }
        }
    }
    #if DEBUG && targetEnvironment(simulator)
    /// UI tests only: this controller shows the test page inside a sheet (`StudioTestPage`).
    var isInTestSheet = false
    #endif
    private(set) var started = false
    /// The process was started for a page that nobody has asked for yet.
    private(set) var isWarm = false
    private var made: WKWebView?
    private var address: NSKeyValueObservation?
    private var recovery = StudioRecovery()
    /// Where a try again and a quiet reload go.
    private lazy var place = StudioAddress(surface: surface)
    private var needsReload = false
    private var processIsGone = false
    private var retryTask: Task<Void, Never>?
    /// A load has begun, and nothing of its page has come yet.
    private var isUnanswered = false
    /// The app's own limit on that, beside the request's: WebKit does not keep to a request's in every case. Whichever
    /// comes first counts.
    private var loadLimit: Task<Void, Never>?
    private var navigation: WKNavigation?
    /// The load the app stopped waiting for. What WebKit still says about it is old news.
    private var givenUp: WKNavigation?
    private lazy var reveal = StudioReveal(waitsForHeader: surface == .studio)
    private var revealTask: Task<Void, Never>?
    private var connection: NWPathMonitor?
    private var connectionWasDown = false

    var surface: StudioWebSurface {
        if case .publication = destination { return .publication }
        return .studio
    }

    var webView: WKWebView {
        if let made { return made }
        let view = makeWebView()
        made = view
        return view
    }

    init(destination: WebStudioDestination) {
        self.destination = destination
        super.init()
        if destination.url == nil {
            loading = false
            failure = .unavailable
        }
    }

    deinit {
        retryTask?.cancel()
        loadLimit?.cancel()
        revealTask?.cancel()
        connection?.cancel()
    }

    /// Whether the page is at `path` or on its way there, so opening it again has nothing to load.
    func isShowing(_ path: StudioPath) -> Bool {
        started && failure == nil && place.isShowing(path, at: made?.url)
    }

    /// Starts the web view's process and loads nothing: a script needs no page, and the first page then finds the
    /// process there.
    func startProcess() {
        guard !started, !isWarm, destination.url != nil else { return }
        isWarm = true
        let webView = webView
        Task { _ = try? await webView.runScript("return true", in: .defaultClient) }
    }

    /// Loads the destination the first time the web view is shown.
    func startIfNeeded() {
        guard !started, let url = destination.url else { return }
        open(url)
    }

    /// Loads `url` as a page of its own. A page on screen is put aside first: until the new one has loaded, the last
    /// comic would look like the one just opened, and would still take taps.
    func open(_ url: URL) {
        if painted { putAside() }
        recovery.startOver(at: Date())
        asks += 1
        load(url)
    }

    /// The Studio's own header is on the page: it is there to use, whatever pictures are still on their way.
    func studioHeaderAppeared() {
        guard !painted, reveal.onHeader == .show else { return }
        loading = false
        showPage()
    }

    /// Try again, and the quiet try when the person or the connection comes back.
    func retry() {
        guard destination.url != nil else { return }
        #if DEBUG && targetEnvironment(simulator)
        StudioTestPage.isSilent = false
        #endif
        recovery.startOver(at: Date())
        asks += 1
        load(resumeAddress)
    }

    /// Starts the page on screen again at the same place, once somebody sees it.
    func startAgain() {
        guard started, failure == nil else { return }
        reloadQuietly()
    }

    /// Asks a page that should be alive whether it is: after a long time in the background its process can be gone
    /// without WebKit having said so.
    func checkPageIsAlive() {
        guard started, !processIsGone, failure == nil, let made else { return }
        Task { [weak self] in
            do {
                _ = try await made.runScript("return true", in: .defaultClient)
            } catch let error as WKError where error.code == .webContentProcessTerminated {
                guard let self, self.made === made else { return }
                self.processEnded()
            } catch {
                // Any other answer comes from a page that is there.
            }
        }
    }

    /// Lets go of the web view and its page. The next `webView` is a new one.
    func discard() {
        retryTask?.cancel()
        retryTask = nil
        loadIsAnswered()
        navigation = nil
        givenUp = nil
        revealTask?.cancel()
        stopWatchingConnection()
        address = nil
        if let made {
            made.navigationDelegate = nil
            made.uiDelegate = nil
            made.stopLoading()
            made.removeFromSuperview()
        }
        made = nil
        started = false
        isWarm = false
        painted = false
        opening = nil
        loading = true
        failure = nil
        safariLink = nil
        place = StudioAddress(surface: surface)
        needsReload = false
        processIsGone = false
        isPutAside = false
        recovery = StudioRecovery()
        webViewNumber += 1
        onPageChange?()
    }

    private func load(_ url: URL) {
        started = true
        failure = nil
        loading = true
        needsReload = false
        retryTask?.cancel()
        retryTask = nil
        revealTask?.cancel()
        reveal.pageAsked()
        stopWatchingConnection()
        let isAlive = !processIsGone
        processIsGone = false
        // Another try may come back without the words: a page that took over and then failed is the last to have had them.
        opening = StudioPath(asked: url)
        place.asked(for: url)
        tellPlace()
        navigation = nil
        isUnanswered = true
        watchLoad()
        let webView = webView
        #if DEBUG && targetEnvironment(simulator)
        if surface == .studio, let page = StudioTestPage.html(inSheet: isInTestSheet) {
            guard !StudioTestPage.isSilent else { return }
            // The test page has the comics address, and WebKit holds a page's first alert back until its online check for
            // fraudulent sites has answered: 6 to over 90 seconds on a busy CI Mac. The real Studio keeps the check.
            webView.configuration.preferences.isFraudulentWebsiteWarningEnabled = false
            navigation = webView.loadHTMLString(page, baseURL: url)
            return
        }
        #endif
        guard isAlive, let fragment = url.fragment, !fragment.isEmpty,
              Self.withoutFragment(webView.url) == Self.withoutFragment(url) else {
            navigation = webView.load(Self.request(for: url))
            return
        }
        // Only the words after the # differ from the page on screen, which WebKit takes as a jump inside that page; the
        // Studio reads them once, as a page starts.
        Task {
            let restarted = try? await webView.runScript(
                "history.replaceState(null, '', address); setTimeout(() => location.reload(), 0); return true",
                arguments: ["address": url.absoluteString], in: .defaultClient
            )
            if restarted == nil, resumeAddress == url { navigation = webView.load(Self.request(for: url)) }
        }
    }

    private static func request(for url: URL) -> URLRequest {
        URLRequest(url: url, timeoutInterval: StudioRecovery.loadLimit)
    }

    /// Starts the time a load may take, while somebody waits for it.
    private func watchLoad() {
        loadLimit?.cancel()
        loadLimit = nil
        guard isUnanswered, isShown else { return }
        loadLimit = Task { [weak self] in
            try? await Task.sleep(for: .seconds(StudioRecovery.loadLimit))
            if !Task.isCancelled { self?.giveUpLoad() }
        }
    }

    /// The page begins to arrive, or the load has ended: its time no longer counts.
    private func loadIsAnswered() {
        isUnanswered = false
        loadLimit?.cancel()
        loadLimit = nil
    }

    private func giveUpLoad() {
        givenUp = navigation
        made?.stopLoading()
        take(recovery.loadTookTooLong(at: Date()))
    }

    private func isGivenUp(_ navigation: WKNavigation?) -> Bool {
        navigation != nil && navigation === givenUp
    }

    private static func withoutFragment(_ url: URL?) -> String? {
        url?.absoluteString.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init)
    }

    private var resumeAddress: URL {
        place.resume ?? destination.url ?? DreamStreamHosts.comics
    }

    /// The place asked for, until a page has taken over there: the web view's own address goes back to the last page's
    /// between two tries, and does not change at all when that page's place is asked for again.
    private func tellPlace() {
        onAddressChange?(place.resume)
    }

    private func reloadQuietly() {
        guard isShown else {
            needsReload = true
            return
        }
        load(resumeAddress)
    }

    private func loadFailed(_ problem: StudioRecovery.Problem) {
        loadIsAnswered()
        guard isShown || problem != .passing else {
            // Nobody waits for it: it is asked for again when somebody looks.
            needsReload = true
            return
        }
        take(recovery.loadFailed(problem, at: Date()))
    }

    private func take(_ step: StudioRecovery.Step) {
        loadIsAnswered()
        switch step {
        case .loadAgain(let wait):
            loading = true
            retryTask?.cancel()
            guard wait > 0 else {
                reloadQuietly()
                return
            }
            retryTask = Task { [weak self] in
                try? await Task.sleep(for: .seconds(wait))
                guard !Task.isCancelled, let self else { return }
                self.retryTask = nil
                self.reloadQuietly()
            }
        case .show(let failure):
            loading = false
            self.failure = failure
            onPageChange?()
            if failure == .offline { watchConnection() }
        }
    }

    private func processEnded() {
        // One that has shown nothing yet may go: the first page starts another.
        isWarm = false
        guard started else { return }
        // The delegate and `checkPageIsAlive` can both report the same end.
        guard !processIsGone else { return }
        processIsGone = true
        isPutAside = false
        hidePage()
        opening = StudioPath(asked: resumeAddress)
        onPageChange?()
        take(recovery.processEnded(at: Date()))
    }

    /// While the offline screen is up, the page comes back by itself once the connection does.
    private func watchConnection() {
        stopWatchingConnection()
        let monitor = NWPathMonitor()
        connection = monitor
        connectionWasDown = false
        monitor.pathUpdateHandler = { [weak self] path in
            let isUp = path.status == .satisfied
            MainActor.assumeIsolated { self?.connectionChanged(isUp: isUp) }
        }
        monitor.start(queue: .main)
    }

    private func connectionChanged(isUp: Bool) {
        guard connection != nil else { return }
        if !isUp {
            connectionWasDown = true
        } else if connectionWasDown {
            retry()
        }
    }

    private func stopWatchingConnection() {
        connection?.cancel()
        connection = nil
    }

    /// Hides the page on screen, so what is behind it says what is opening.
    private func putAside() {
        isPutAside = true
        hidePage()
    }

    /// See-through over whatever is behind it. The Studio's page is hidden with it, from VoiceOver and from touches too:
    /// what it draws before it is ready is not for anybody yet.
    private func hidePage() {
        painted = false
        revealTask?.cancel()
        guard let made else { return }
        made.isOpaque = false
        made.backgroundColor = .clear
        made.scrollView.backgroundColor = .clear
        if surface == .studio { setShown(false, in: made) }
    }

    /// The page takes the place of what is behind it, on opaque paper. The Studio's fades in over the words that said it
    /// was opening.
    private func showPage() {
        revealTask?.cancel()
        painted = true
        isPutAside = false
        recovery.pageShown()
        guard let made else { return }
        made.isOpaque = true
        made.backgroundColor = .dsPaper
        made.scrollView.backgroundColor = .dsPaper
        if made.alpha == 1 || made.window == nil || UIAccessibility.isReduceMotionEnabled {
            setShown(true, in: made)
        } else {
            UIView.animate(withDuration: 0.25, delay: 0, options: [.curveEaseOut, .allowUserInteraction]) {
                self.setShown(true, in: made)
            }
        }
    }

    private func setShown(_ isShown: Bool, in webView: WKWebView) {
        webView.alpha = isShown ? 1 : 0
        webView.isUserInteractionEnabled = isShown
        webView.accessibilityElementsHidden = !isShown
    }

    private func pageLoaded() {
        guard !painted else { return }
        switch reveal.onLoaded {
        case .stay:
            break
        case .show:
            showPage()
        case .showAfter(let wait):
            revealTask?.cancel()
            revealTask = Task { [weak self] in
                try? await Task.sleep(for: .seconds(wait))
                if !Task.isCancelled { self?.showPage() }
            }
        }
    }

    private func makeWebView() -> WKWebView {
        let configuration = WKWebViewConfiguration()
        // The public reader runs signed out and keeps nothing: no Studio session, cookies or storage (app-map bug 5).
        configuration.websiteDataStore = surface == .publication ? .nonPersistent() : .default()
        configuration.allowsInlineMediaPlayback = true
        configure?(configuration.userContentController)
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = self
        view.uiDelegate = self
        view.allowsBackForwardNavigationGestures = false
        view.allowsLinkPreview = false
        view.isOpaque = false
        view.backgroundColor = .clear
        view.scrollView.backgroundColor = .clear
        view.underPageBackgroundColor = .dsPaper
        if surface == .studio { setShown(false, in: view) }
        address = view.observe(\.url) { [weak self] _, _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                self.place.isAt(self.made?.url)
                self.tellPlace()
            }
        }
        return view
    }

    /// Carries out a decision; every answer but `allow` and `download` cancels WebKit's own navigation.
    private func perform(_ decision: StudioNavigationDecision, in webView: WKWebView) -> WKNavigationActionPolicy {
        switch decision {
        case .allow:
            return .allow
        case .download:
            return .download
        case .cancel:
            break
        case .loadInPlace(let url):
            webView.load(URLRequest(url: url))
        case .openPublication(let url):
            if onOpenPublication?(url) != true { showInSafariSheet(url) }
        case .showInSafariSheet(let url):
            showInSafariSheet(url)
        case .openOutside(let url):
            if let openURL {
                openURL(url)
            } else {
                UIApplication.shared.open(url)
            }
        }
        return .cancel
    }

    /// One Safari sheet at a time: while it is up the page behind it cannot be tapped, so a second request is a script's.
    private func showInSafariSheet(_ url: URL) {
        guard safariLink == nil else { return }
        safariLink = SafariSheet.Link(url: url)
    }

    /// The navigation as `StudioNavigationPolicy` reads it; nil when it has no URL.
    private static func request(for action: WKNavigationAction) -> WebNavigationRequest? {
        guard let url = action.request.url else { return nil }
        let target: WebNavigationTarget
        if let frame = action.targetFrame {
            target = frame.isMainFrame ? .mainFrame : .subframe
        } else {
            target = .newWindow
        }
        // WebKit declares `sourceFrame` non-optional but has answered nil for loads the app starts itself; reading it
        // through Objective-C keeps a missing frame nil instead of crashing.
        let source = action.value(forKey: "sourceFrame") as? WKFrameInfo
        return WebNavigationRequest(url: url, target: target, cause: cause(of: action.navigationType),
                                    sourceIsMainFrame: source?.isMainFrame ?? false,
                                    sourceOrigin: source.map { WebFrameOrigin($0.securityOrigin) },
                                    isDownload: action.shouldPerformDownload)
    }

    private static func cause(of type: WKNavigationType) -> WebNavigationCause {
        switch type {
        case .linkActivated: return .linkTap
        case .formSubmitted, .formResubmitted: return .formSubmit
        case .backForward: return .history
        case .reload: return .reload
        case .other: return .other
        @unknown default: return .other
        }
    }

    private func showsPanels(for frame: WKFrameInfo) -> Bool {
        StudioNavigationPolicy.showsPanels(frameIsMain: frame.isMainFrame, origin: WebFrameOrigin(frame.securityOrigin))
    }

    private static func devices(for type: WKMediaCaptureType) -> [AVMediaType] {
        switch type {
        case .camera: return [.video]
        case .microphone: return [.audio]
        case .cameraAndMicrophone: return [.video, .audio]
        @unknown default: return []
        }
    }

    private static func access(for device: AVMediaType) -> WebCaptureAccess {
        switch AVCaptureDevice.authorizationStatus(for: device) {
        case .authorized: return .granted
        case .notDetermined: return .notDetermined
        case .denied, .restricted: return .denied
        @unknown default: return .denied
        }
    }
}

extension StudioWebController: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let request = Self.request(for: action) else { return .cancel }
        var storefront: String?
        if StudioNavigationPolicy.needsStorefront(request) {
            storefront = await StorefrontProvider.countryCode()
        }
        return perform(StudioNavigationPolicy.decide(request, surface: surface, storefront: storefront), in: webView)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        if let onDownload {
            onDownload(download)
        } else {
            download.cancel(nil)
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse) async -> WKNavigationResponsePolicy {
        guard response.isForMainFrame else { return .allow }
        guard let url = response.response.url, WebLink.isComicsSite(url), !isGivenUp(navigation) else { return .cancel }
        if let status = (response.response as? HTTPURLResponse)?.statusCode,
           let problem = StudioRecovery.problem(status: status) {
            loadFailed(problem)
            return .cancel
        }
        return .allow
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        guard !isGivenUp(navigation) else { return }
        self.navigation = navigation
        loading = true
        failure = nil
        place.movesOn(to: webView.url)
        // A page on its way that goes on to another one. A page in use may take its own time.
        if !painted, !isUnanswered {
            isUnanswered = true
            watchLoad()
        }
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        guard !isGivenUp(navigation) else { return }
        loadIsAnswered()
        place.settled()
        // Signing in goes through more than one page: the wait is over with the last of them.
        if !painted { revealTask?.cancel() }
        reveal.pageTookOver()
        tellPlace()
        onPageChange?()
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard !isGivenUp(navigation) else { return }
        loading = false
        recovery.pageLoaded()
        pageLoaded()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        recordFailure(error, of: navigation)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        recordFailure(error, of: navigation)
    }

    private func recordFailure(_ error: Error, of navigation: WKNavigation?) {
        guard !isGivenUp(navigation) else { return }
        let underlying = error as NSError
        if let problem = StudioRecovery.problem(domain: underlying.domain, code: underlying.code) {
            loadFailed(problem)
        } else if retryTask == nil, !needsReload, failure == nil, made?.isLoading == false {
            // A load that was replaced or stopped on purpose: the page that was there is still there.
            loadIsAnswered()
            loading = false
            place.settled()
            tellPlace()
            if isPutAside {
                opening = nil
                showPage()
            } else if !painted, reveal.onStopped == .show {
                showPage()
            }
        }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        processEnded()
    }
}

extension StudioWebController: WKUIDelegate {
    /// `target="_blank"` and `window.open`: never a new web view. The same table answers, in place, in a sheet or
    /// outside the app.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard var asked = Self.request(for: action) else { return nil }
        asked.target = .newWindow
        let request = asked
        if StudioNavigationPolicy.needsStorefront(request) {
            let surface = surface
            Task {
                let storefront = await StorefrontProvider.countryCode()
                _ = perform(StudioNavigationPolicy.decide(request, surface: surface, storefront: storefront), in: webView)
            }
        } else {
            _ = perform(StudioNavigationPolicy.decide(request, surface: surface, storefront: nil), in: webView)
        }
        return nil
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable () -> Void) {
        guard showsPanels(for: frame) else {
            completionHandler()
            return
        }
        WebUIPanels.showAlert(message, over: webView, completion: completionHandler)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable (Bool) -> Void) {
        guard showsPanels(for: frame) else {
            completionHandler(false)
            return
        }
        WebUIPanels.showConfirm(message, over: webView, completion: completionHandler)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping @MainActor @Sendable (String?) -> Void) {
        guard showsPanels(for: frame) else {
            completionHandler(nil)
            return
        }
        WebUIPanels.showPrompt(prompt, defaultText: defaultText, over: webView, completion: completionHandler)
    }

    /// The async form has a name of its own in WebKit; under the completion handler's name it is never called.
    func webView(_ webView: WKWebView, decideMediaCapturePermissionsFor origin: WKSecurityOrigin,
                 initiatedBy frame: WKFrameInfo, type: WKMediaCaptureType) async -> WKPermissionDecision {
        let devices = Self.devices(for: type)
        let access = WebCaptureAccess.combined(devices.map { Self.access(for: $0) })
        switch StudioNavigationPolicy.capture(surface: surface, frameIsMain: frame.isMainFrame,
                                              origin: WebFrameOrigin(origin), access: access) {
        case .grant:
            return .grant
        case .deny:
            return .deny
        case .askSystem:
            // The system's own prompt, once per device; WebKit adds none of its own after a grant.
            for device in devices where AVCaptureDevice.authorizationStatus(for: device) == .notDetermined {
                guard await AVCaptureDevice.requestAccess(for: device) else { return .deny }
            }
            return WebCaptureAccess.combined(devices.map { Self.access(for: $0) }) == .granted ? .grant : .deny
        }
    }
}

extension WebFrameOrigin {
    @MainActor
    init(_ origin: WKSecurityOrigin) {
        self.init(scheme: origin.protocol, host: origin.host, port: origin.port)
    }
}
