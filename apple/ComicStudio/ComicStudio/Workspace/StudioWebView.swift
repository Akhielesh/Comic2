import AVFoundation
import SwiftUI
import UIKit
import WebKit

/// The SwiftUI face of a studio web view. SwiftUI makes and drops this view as it likes; it only ever puts the
/// controller's one `WKWebView` in a plain container. The web view, its page and its history belong to the controller,
/// so nothing here makes a second web view or reloads the page (P3b keeps one web view for the whole app the same way).
struct StudioWebView: UIViewRepresentable {
    let controller: StudioWebController
    /// Where a comic's reader or share link from the Studio goes; nil shows it in an in-app Safari sheet until the
    /// native reader takes it (P9).
    var onOpenPublication: ((URL) -> Void)?

    func makeUIView(context: Context) -> StudioWebContainer {
        let container = StudioWebContainer()
        container.hold(controller.webView)
        controller.startIfNeeded()
        return container
    }

    func updateUIView(_ container: StudioWebContainer, context: Context) {
        container.hold(controller.webView)
        controller.onOpenPublication = onOpenPublication
        controller.openURL = context.environment.openURL
    }
}

/// A plain view holding the web view edge to edge. Moving the web view into another container keeps its page.
final class StudioWebContainer: UIView {
    func hold(_ webView: WKWebView) {
        guard webView.superview !== self else { return }
        webView.removeFromSuperview()
        webView.frame = bounds
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        addSubview(webView)
    }
}

/// Drives one web view for a `WebStudioDestination` with nothing of a browser around it (R77, R91, D8):
/// - every navigation goes through `StudioNavigationPolicy` (a tapped page outside DreamStream in an in-app Safari sheet,
///   a top-up page opened in a new window to Safari on the United States storefront and silently nowhere else, a tapped
///   Mail, Phone or Messages link outside the app, a comic's reader link to `onOpenPublication`; a script, a form or a
///   redirect never takes the page off the site), with no alert or "Open …?" confirmation;
/// - the page's `alert`, `confirm` and `prompt` are native alerts from the topmost presented controller (`WebUIPanels`);
/// - no back-forward swipe and no link previews; the view is see-through until its first page has loaded, so whatever
///   is behind it (paper, the workspace's placeholder) shows instead of a white flash, and paper under the page;
/// - camera and microphone only for the Studio's own main frame, after the system permission (no WebKit prompt);
/// - a publication (the reader's original layout) keeps no website data and stays on its `/c/<slug>` pages.
@MainActor
final class StudioWebController: NSObject, ObservableObject {
    let destination: WebStudioDestination
    @Published private(set) var loading = true
    @Published private(set) var loadError: String?
    /// Whether the first page has loaded and drawn itself; until then the web view is see-through.
    @Published private(set) var painted = false
    /// The page outside DreamStream shown in an in-app Safari sheet, if any.
    @Published var safariLink: SafariSheet.Link?
    /// Set by `StudioWebView` from its owner.
    var onOpenPublication: ((URL) -> Void)?
    /// The environment's `openURL`, set by `StudioWebView`; the system's when unset.
    var openURL: OpenURLAction?
    #if DEBUG && targetEnvironment(simulator)
    /// UI tests only: this controller shows the test page inside a sheet (`StudioTestPage`).
    var isInTestSheet = false
    #endif
    private var started = false

    var surface: StudioWebSurface {
        if case .publication = destination { return .publication }
        return .studio
    }

    lazy var webView: WKWebView = makeWebView()

    init(destination: WebStudioDestination) {
        self.destination = destination
        super.init()
        if destination.url == nil {
            loading = false
            loadError = "This link does not identify a published DreamStream comic."
        }
    }

    /// Loads the destination the first time the web view is shown.
    func startIfNeeded() {
        guard !started, let url = destination.url else { return }
        started = true
        #if DEBUG && targetEnvironment(simulator)
        if surface == .studio, let page = StudioTestPage.html(inSheet: isInTestSheet) {
            webView.loadHTMLString(page, baseURL: url)
            return
        }
        #endif
        webView.load(URLRequest(url: url))
    }

    func retry() {
        guard let url = destination.url else { return }
        started = true
        loadError = nil
        loading = true
        if webView.url != nil {
            webView.reload()
        } else {
            webView.load(URLRequest(url: url))
        }
    }

    private func makeWebView() -> WKWebView {
        let configuration = WKWebViewConfiguration()
        // The public reader runs signed out and keeps nothing: no Studio session, cookies or storage (app-map bug 5).
        configuration.websiteDataStore = surface == .publication ? .nonPersistent() : .default()
        configuration.allowsInlineMediaPlayback = true
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = self
        view.uiDelegate = self
        view.allowsBackForwardNavigationGestures = false
        view.allowsLinkPreview = false
        view.isOpaque = false
        view.backgroundColor = .clear
        view.scrollView.backgroundColor = .clear
        view.underPageBackgroundColor = .dsPaper
        return view
    }

    /// Carries out a decision; every answer but `allow` cancels WebKit's own navigation.
    private func perform(_ decision: StudioNavigationDecision, in webView: WKWebView) -> WKNavigationActionPolicy {
        switch decision {
        case .allow:
            return .allow
        case .cancel:
            break
        case .loadInPlace(let url):
            webView.load(URLRequest(url: url))
        case .openPublication(let url):
            if let onOpenPublication {
                onOpenPublication(url)
            } else {
                showInSafariSheet(url)
            }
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

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse) async -> WKNavigationResponsePolicy {
        guard response.isForMainFrame else { return .allow }
        guard let url = response.response.url, WebLink.isComicsSite(url) else { return .cancel }
        if let status = (response.response as? HTTPURLResponse)?.statusCode, status >= 400 {
            loading = false
            loadError = "The server returned HTTP \(status)."
            return .cancel
        }
        return .allow
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        loading = true
        loadError = nil
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loading = false
        guard !painted else { return }
        // The first page has drawn itself: from now on the web view paints its own paper and can be opaque again.
        painted = true
        webView.backgroundColor = .dsPaper
        webView.scrollView.backgroundColor = .dsPaper
        webView.isOpaque = true
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        recordFailure(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        recordFailure(error)
    }

    private func recordFailure(_ error: Error) {
        let underlying = error as NSError
        if underlying.domain == NSURLErrorDomain && underlying.code == NSURLErrorCancelled { return }
        // WebKit also reports an intentional policy cancellation as error 102.
        if underlying.domain == "WebKitErrorDomain" && underlying.code == 102 { return }
        loading = false
        loadError = underlying.localizedDescription
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        loading = false
        loadError = "\(destination.title) was interrupted. Reload to resume."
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

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType) async -> WKPermissionDecision {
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
