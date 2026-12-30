import AVFoundation
import Observation
import UIKit
import WebKit

/// The app's one Studio (docs/ios/README.md § 3, EXPERIENCE.md § 6): a single web view that stays while the app runs, so
/// opening the workspace again shows it as it was. It answers the bridge, runs native Back, keeps photos until the Studio
/// has stored them and the rest of a scan until the person adds it, and brings the page back when the system ended it.
/// The workspace shows it; `StudioRunFollower` goes on from `runs` once it has closed; the shell reads `closesOnCommand`;
/// the account calls `forgetAccount` and `accountDidSignIn` and sets `openAccount` and `openReader`.
@MainActor
@Observable
final class StudioSession {
    static let shared = StudioSession()

    /// The work the Studio has told the app about.
    private(set) var runs = StudioRuns()
    /// Where the Studio is, or is going, without anything of the person's but the comic's id. Nil until its first page.
    private(set) var place: StudioPath?
    /// A photo picker, the camera, the share sheet or dictation is up, or photos are being made ready: links wait.
    /// So they do for a file from the page and for the words that it could not be saved.
    private(set) var showsSystemSheet = false
    private(set) var isAddingPhotos = false
    private(set) var selectionHaptics = 0
    private(set) var impactHaptics = 0
    /// Runs the person approved in the Studio that have started.
    private(set) var acceptedRuns = 0
    private var agreement: StudioBridgeAgreement?
    private var navState: StudioNavState?
    private var showsStudioHeader = false
    /// Another place is on its way, and the page that was here is hidden.
    private var isOpening = false

    /// Shows the app's Account sheet over the Studio; true once it is up. Set by the account; until then the Studio
    /// keeps its own account page.
    @ObservationIgnored var openAccount: (() -> Bool)?
    /// Reads one of the person's own comics in the app's reader over the Studio, and says whether it did. Set by the
    /// account; until then the Studio reads it itself.
    @ObservationIgnored var openReader: ((StudioReaderRequest) async -> StudioBridgeAnswer)?
    /// Whether the app's own notifications are on: the Studio then stays quiet, so nobody hears both.
    @ObservationIgnored var alertsMuted = false {
        didSet { if alertsMuted != oldValue { tell(StudioAppMessage.muteAlerts(alertsMuted)) } }
    }

    @ObservationIgnored let web = StudioWebController(destination: .studio)
    @ObservationIgnored let downloads = StudioDownloads()
    @ObservationIgnored private let bridge = StudioBridge()
    @ObservationIgnored private let media = StudioMediaStore()
    @ObservationIgnored private let picker = StudioMediaPicker()
    @ObservationIgnored private let shareSheet = StudioShareSheet()
    @ObservationIgnored private let dictation = StudioDictation()
    /// The view that shows the workspace now, and how it closes.
    @ObservationIgnored private var holder: UUID?
    @ObservationIgnored private var onLeave: (() -> Void)?
    @ObservationIgnored private var isInBackground = false
    @ObservationIgnored private var memoryWasShort: Date?
    @ObservationIgnored private var warmingUp: Task<Void, Never>?
    @ObservationIgnored private var isGoingBack = false
    @ObservationIgnored private var signingIn: Task<Bool, Never>?
    /// Counts the sign-outs, so photos chosen before one are never kept for the next person.
    @ObservationIgnored private var account = 0
    @ObservationIgnored private var isForgetting = false
    @ObservationIgnored private var waitingDestination: WebStudioDestination?
    @ObservationIgnored private var storefront: String?
    @ObservationIgnored private var knowsStorefront = false
    @ObservationIgnored private var storefrontTask: Task<Void, Never>?

    private init() {
        bridge.session = self
        downloads.session = self
        web.isShown = false
        web.configure = { [bridge] controller in bridge.attach(to: controller) }
        web.onDownload = { [downloads] in downloads.take($0) }
        web.onPageChange = { [weak self] in self?.pageChanged() }
        web.onPutAside = { [weak self] isAside in self?.isOpening = isAside }
        web.onAddressChange = { [weak self] url in
            if let place = url.flatMap({ StudioPath(resuming: $0) }), place != self?.place { self?.place = place }
        }
        followTheApp()
    }

    // MARK: The workspace

    /// Whether the Studio has a place to show again; false after a launch or a sign-out.
    var remembersPlace: Bool { web.started || place != nil }

    /// Whether a workspace shows the Studio.
    var isOpen: Bool { holder != nil }

    /// Whether the person has the Studio in front of them, at rest and with nothing over it.
    var isInFront: Bool {
        isOpen && !isInBackground && !showsSystemSheet && WebUIPanels.isUncovered(web.webView)
            && (web.webView.superview as? StudioWebContainer)?.isMoving != true
    }

    /// A file from the page is still being saved.
    var isPreparingFile: Bool { downloads.isPreparing }

    /// The native Close shows everywhere but under a Studio header that has its own way out.
    var showsClose: Bool {
        !(showsStudioHeader && agreement?.offers(.leave) == true)
    }

    /// ⌘W and Escape close the workspace only when the Studio has nothing open and nothing to go back to (R75).
    var closesOnCommand: Bool {
        StudioBack.step(navState, isOpening: isOpening) == .closeWorkspace
    }

    /// Somebody signed in is likely to open the Studio: after a launch, after a sign-in and after the page was let go,
    /// the web view's process starts ahead of that, without loading anything (`StudioWarmUp`).
    func warmUp() {
        warmingUp?.cancel()
        warmingUp = Task {
            guard (try? await Task.sleep(for: .seconds(StudioWarmUp.settlesAfter))) != nil, !isForgetting else { return }
            let isSignedIn = AccountSession.shared.phase == .signedIn
            if isSignedIn {
                tidyMedia()
                followStorefront()
            }
            let warmUp = StudioWarmUp(isSignedIn: isSignedIn, hasPage: web.started, isWarm: web.isWarm,
                                      isInBackground: isInBackground,
                                      isLowPower: ProcessInfo.processInfo.isLowPowerModeEnabled,
                                      memoryWasShort: memoryWasShort)
            if warmUp.isDue(at: Date()) { web.startProcess() }
        }
    }

    /// The workspace is on screen. `.studio` shows the Studio as it was left; a path goes there, unless it is a plain
    /// place the Studio is already at.
    /// The one Studio moves to the window that asks for it: a workspace another window still shows closes.
    func open(_ destination: WebStudioDestination, by key: UUID, onLeave: (() -> Void)?) {
        if let holder, holder != key {
            let leave = self.onLeave
            let wasAsking = signingIn != nil
            close(by: holder)
            leave?()
            // The page that asked to sign in has been told no, and shows its own form for good: a new page asks again.
            if wasAsking { discardPage() }
        }
        holder = key
        self.onLeave = onLeave
        StudioRunFollower.shared.studioOpened()
        followStorefront()
        if isForgetting {
            // The last person's sign-in is still being cleared; the Studio starts once it is gone.
            waitingDestination = destination
        } else {
            show(destination)
        }
        updateShown()
    }

    private func show(_ destination: WebStudioDestination) {
        if let path = destination.studioPath, !web.isShowing(path) {
            web.open(path.url)
        } else if web.failure != nil {
            web.retry()
        } else if !web.started, let place {
            // Its page was let go while the workspace was closed.
            web.open(place.url)
        } else {
            web.startIfNeeded()
        }
    }

    /// The workspace left the screen. Its page stays.
    func close(by key: UUID) {
        guard holder == key else { return }
        holder = nil
        onLeave = nil
        if web.started { web.webView.endEditing(true) }
        bridge.workspaceClosed()
        picker.cancel()
        shareSheet.cancel()
        dictation.cancel()
        downloads.cancel()
        updateShown()
        // What ended meanwhile ended in front of the person.
        runs.clearSettled()
        StudioRunFollower.shared.studioClosed()
    }

    /// What native Back does now.
    var backStep: StudioBack.Step {
        StudioBack.step(navState, isOpening: isOpening, hasFailed: web.failure != nil)
    }

    /// Native Back (docs/ios/README.md § 3.3). `step` is what it was to do when the person began it.
    func goBack(_ step: StudioBack.Step) {
        switch step {
        case .ignore:
            break
        case .closeWorkspace:
            onLeave?()
        case .askStudio:
            guard !isGoingBack else { return }
            isGoingBack = true
            // A page that does not answer cannot offer its own way out either: the native Close comes back.
            let patience = Task {
                try? await Task.sleep(for: .seconds(3))
                guard !Task.isCancelled else { return }
                showsStudioHeader = false
                isGoingBack = false
            }
            Task {
                let reply = try? await web.webView.runScript("return await window.dsStudio.back()", in: .page)
                patience.cancel()
                isGoingBack = false
                if StudioBack.closesWorkspace(after: reply) { onLeave?() }
            }
        }
    }

    /// VoiceOver's escape gesture: Back, or Close where the Studio has not said where it stands.
    func escape() {
        if navState == nil {
            onLeave?()
        } else {
            goBack(backStep)
        }
    }

    /// Closes the workspace as its Close button does.
    func closeWorkspace() {
        onLeave?()
    }

    // MARK: Runs

    func note(_ run: StudioRun) {
        runs.note(run)
    }

    /// Nothing runs in this comic any more, or the app cannot tell.
    func clearRuns(of comic: UUID) {
        runs.clear(comic: comic)
    }

    /// The comic was deleted. A Studio that was left at it starts over, so it never opens on something that is gone.
    func forget(_ comic: UUID) {
        clearRuns(of: comic)
        guard place?.comicID == comic.uuidString.lowercased() else { return }
        discardPage()
        place = nil
        if holder != nil { show(.studio) }
    }

    // MARK: The account

    /// The app signed out or changed accounts: nothing of the last person's Studio stays on the device.
    func forgetAccount() async {
        isForgetting = true
        account += 1
        discardPage()
        // The last person's picker, scanner or share sheet: the new page could not show the sign-in sheet over it.
        picker.cancel()
        shareSheet.cancel()
        runs = StudioRuns()
        StudioRunFollower.shared.forget()
        place = nil
        await media.forgetAll()
        await WKWebsiteDataStore.default().removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(),
                                                      modifiedSince: .distantPast)
        isForgetting = false
        if holder != nil { show(waitingDestination ?? .studio) }
        waitingDestination = nil
    }

    /// The person signs out: the workspace closes first, as its Close button closes it, because a Studio still on screen
    /// would start again and ask for a sign-in.
    func leaveForSignOut() {
        guard let holder else { return }
        let leave = onLeave
        close(by: holder)
        leave?()
    }

    /// Somebody signed in to the app: a Studio that is already there starts again as them. When the Studio itself asked
    /// (`auth.required`) it goes on by itself.
    func accountDidSignIn() {
        guard web.started, signingIn == nil else { return }
        web.open((place ?? .home).url)
    }

    // MARK: The bridge

    func studioHeader(isShown: Bool) {
        showsStudioHeader = isShown
        if isShown { web.studioHeaderAppeared() }
    }

    func answer(_ message: StudioBridgeMessage) async -> StudioBridgeAnswer {
        if case .hello(let hello) = message { return await greet(hello) }
        guard agreement?.offers(message.action) == true else { return .unavailable }
        guard holder != nil || !message.action.needsWorkspace else {
            // A page that has been told no shows its own sign-in form for good. The next opening starts a new one, which
            // asks the app again.
            if message.action == .signIn { discardPage() }
            return .cancelled
        }
        switch message {
        case .hello, .askToNotify:
            return .unavailable
        case .context:
            return StudioBridgeAnswer(.success, fields: await context().fields(version: agreement?.version ?? 1))
        case .handoff(let request):
            return await handOff(request)
        case .signIn:
            return await signIn()
        case .account:
            return openAccount?() == true ? .success : .unavailable
        case .openReader(let request):
            return await openReader?(request) ?? .unavailable
        case .pickMedia(let request):
            return await pickMedia(request)
        case .acknowledgeMedia(let id):
            media.acknowledge(id)
            return .success
        case .requestMic:
            return await AVCaptureDevice.requestAccess(for: .audio) ? .success : .denied
        case .playHaptic(let style):
            return play(style)
        case .share(let request):
            return await share(request)
        case .dictate(let language):
            return await dictate(in: language)
        case .navState(let state):
            navState = state
            return .success
        case .leave:
            // After the answer is on its way: closing ends every request that is still open.
            let leave = onLeave
            Task { leave?() }
            return leave == nil ? .unavailable : .success
        case .runState(let run):
            runs.note(run)
            StudioRunFollower.shared.hear(run)
            return .success
        }
    }

    private func greet(_ hello: StudioBridgeHello) async -> StudioBridgeAnswer {
        let build = StudioBridgeBuild(handsOffSignIn: StudioAccountSeam.handoff != nil,
                                      signsIn: StudioAccountSeam.signIn != nil, opensAccount: openAccount != nil,
                                      opensReader: openReader != nil)
        let agreement = build.agree(with: hello)
        self.agreement = agreement
        picker.follow(web.webView)
        let pending = agreement.version >= 2 ? await media.pageStarted() : 0
        if alertsMuted { Task { tell(StudioAppMessage.muteAlerts(true)) } }
        return agreement.answer(pendingMedia: pending)
    }

    private func handOff(_ request: StudioHandoffRequest) async -> StudioBridgeAnswer {
        guard let account = StudioAccountSeam.handoff else { return .unavailable }
        switch await account.studioHandoff(request) {
        case .url(let url):
            guard StudioHandoffRules.accepts(url, for: request) else { return .unavailable }
            return StudioBridgeAnswer(.success, fields: ["url": .string(url.absoluteString)])
        case .signedOut:
            return .denied
        case .unavailable:
            return .unavailable
        }
    }

    private func signIn() async -> StudioBridgeAnswer {
        guard let signIn = StudioAccountSeam.signIn else { return .unavailable }
        // One sign-in, also for a page that started again while it was up: the new page waits for the same answer.
        let task = signingIn ?? Task { await signIn() }
        signingIn = task
        let isSignedIn = await task.value
        if signingIn == task { signingIn = nil }
        return isSignedIn ? .success : .cancelled
    }

    private func pickMedia(_ request: StudioMediaRequest) async -> StudioBridgeAnswer {
        let holds = (agreement?.version ?? 1) >= 2
        if request.source == .pending {
            return holds ? StudioMediaFile.answer(await media.takePending(max: request.max)) : .unavailable
        }
        guard !showsSystemSheet else { return .cancelled }
        let account = account
        // The clock the page's own timer runs on: it stands still while the device sleeps.
        let clock = SuspendingClock()
        let asked = clock.now
        systemSheet(isShown: true)
        defer {
            isAddingPhotos = false
            systemSheet(isShown: false)
        }
        let picked: StudioPickedPhotos
        // Kept before they are handed over: when the page ended meanwhile, the next one is offered them.
        var files: [StudioMediaFile] = []
        if request.source == .camera, StudioMediaPicker.hasCamera {
            // Only a page that can say it stored them is given what the app keeps.
            let person = holds ? AccountSession.shared.user?.id : nil
            let rest = await restOfScan(for: person)
            guard account == self.account else { return .cancelled }
            switch await picker.useCamera(room: request.max, rest: rest, over: web.webView,
                                          willPrepare: { isAddingPhotos = true }) {
            case .photos(let photos): picked = photos
            case .restOfScan:
                isAddingPhotos = true
                picked = StudioPickedPhotos([])
                files = await media.deliverRest(max: request.max, for: person)
            case .cancelled: return .cancelled
            case .denied: return .denied
            }
        } else {
            picked = StudioPickedPhotos(await picker.choose(max: request.max, over: web.webView,
                                                            willPrepare: { isAddingPhotos = true }))
        }
        for index in 0..<picked.count {
            let photo = await picked.photo(index)
            guard account == self.account else { return .cancelled }
            files.append(await media.deliver(photo, held: holds))
        }
        guard account == self.account else { return .cancelled }
        if holds, !files.isEmpty, StudioMediaRequest.isTooLate(after: asked.duration(to: clock.now)) {
            // The page has stopped listening, and would neither show these nor ask again. A fresh start offers them.
            web.startAgain()
            return .cancelled
        }
        return StudioMediaFile.answer(files)
    }

    /// The pages of the last scan that wait for `person`, and the way to keep the next ones; nil when nobody is known to
    /// keep them for.
    private func restOfScan(for person: String?) async -> StudioRestOfScan? {
        guard let person else { return nil }
        return StudioRestOfScan(waiting: await media.restCount(for: person)) { [media] range, pages in
            await media.keepRest(range, of: pages, for: person)
        }
    }

    private func share(_ request: StudioShareRequest) async -> StudioBridgeAnswer {
        guard !showsSystemSheet else { return .cancelled }
        systemSheet(isShown: true)
        defer { systemSheet(isShown: false) }
        return await shareSheet.open(request, over: web.webView) ? .success : .cancelled
    }

    private func dictate(in language: String?) async -> StudioBridgeAnswer {
        guard !showsSystemSheet else { return .cancelled }
        systemSheet(isShown: true)
        defer { systemSheet(isShown: false) }
        return .dictation(await dictation.take(language: language, over: web.webView))
    }

    private func play(_ style: StudioHaptic?) -> StudioBridgeAnswer {
        switch style {
        case .selection?: selectionHaptics += 1
        case .light?, .medium?: impactHaptics += 1
        case .success?: acceptedRuns += 1
        case nil: return .cancelled
        }
        return .success
    }

    /// The storefront answers in a moment; the Studio waits for it a little, and hears of it later otherwise.
    private func context() async -> StudioContext {
        for _ in 0..<15 where !knowsStorefront {
            try? await Task.sleep(for: .milliseconds(100))
        }
        return currentContext
    }

    private var currentContext: StudioContext {
        let category = UIApplication.shared.preferredContentSizeCategory
        return StudioContext(storefront: storefront, textScale: StudioTextScale.scale(for: category.rawValue))
    }

    /// Sends the page a message of the app's own; a v1 page takes none.
    private func tell(_ message: [String: Any]) {
        guard let agreement, agreement.version >= 2 else { return }
        Task {
            _ = try? await web.webView.runScript("return await window.dsStudio.receive(message)",
                                                 arguments: ["message": message], in: .page)
        }
    }

    // MARK: The page and the app

    private func pageChanged() {
        bridge.pageChanged()
        dictation.cancel()
        agreement = nil
        navState = nil
        showsStudioHeader = false
    }

    /// Lets the page go, with the files it was giving.
    private func discardPage() {
        downloads.cancel()
        web.discard()
        warmUp()
    }

    /// A page that ends while the person chooses photos comes back only once they are kept for it.
    func systemSheet(isShown: Bool) {
        showsSystemSheet = isShown
        updateShown()
    }

    /// Pictures that have waited for a day go now, not only when the Studio opens. Never while the person chooses some.
    private func tidyMedia() {
        guard !showsSystemSheet, !isForgetting else { return }
        Task { await media.tidy(for: AccountSession.shared.user?.id) }
    }

    private func updateShown() {
        web.isShown = holder != nil && !isInBackground && !showsSystemSheet
    }

    private func followStorefront() {
        guard storefrontTask == nil else { return }
        storefrontTask = Task { [weak self] in
            self?.storefrontIs(await StorefrontProvider.countryCode())
            for await code in StorefrontProvider.updates() { self?.storefrontIs(code) }
        }
    }

    private func storefrontIs(_ code: String?) {
        let isNew = !knowsStorefront || code != storefront
        storefront = code
        knowsStorefront = true
        if isNew { tell(StudioAppMessage.context(currentContext)) }
    }

    private func followTheApp() {
        follow(UIApplication.didEnterBackgroundNotification) { session in
            session.isInBackground = true
            session.updateShown()
        }
        follow(UIApplication.willEnterForegroundNotification) { session in
            session.isInBackground = false
            session.updateShown()
            session.tidyMedia()
            guard session.holder != nil else { return }
            if session.web.failure != nil {
                session.web.retry()
            } else {
                session.web.checkPageIsAlive()
            }
        }
        follow(UIContentSizeCategory.didChangeNotification) { session in
            session.tell(StudioAppMessage.context(session.currentContext))
        }
        // Nothing goes after a memory warning: the system ends a page nobody sees by itself when it needs the room, and
        // the page then comes back with the words the person had not sent yet. Those live and die with the web view, so
        // it stays. Only nothing new is started for a while.
        follow(UIApplication.didReceiveMemoryWarningNotification) { $0.memoryWasShort = Date() }
    }

    private func follow(_ name: Notification.Name, _ act: @escaping @MainActor @Sendable (StudioSession) -> Void) {
        _ = NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated {
                if let self { act(self) }
            }
        }
    }
}
