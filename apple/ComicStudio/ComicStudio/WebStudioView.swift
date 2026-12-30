import Accessibility
import SwiftUI

/// What a web view shows, by trust level (D8): the signed-in Studio and its dashboard, or a comic's public reader in its
/// original layout.
enum WebStudioDestination {
    /// The Studio as it was left, or its own start.
    case studio
    case myComics
    /// A place in the Studio, such as `/?view=studio&id=<comic>&task=pages` (docs/ios/README.md § 3.5, `StudioPath`). One
    /// that names no such place opens the Studio as `.studio` does.
    case path(String)
    case publication(URL)

    var url: URL? {
        switch self {
        case .studio, .myComics, .path: return (studioPath ?? .home).url
        case .publication(let webURL): return PublishedComicLink(webURL.absoluteString)?.url
        }
    }

    /// The place in the Studio asked for; nil for the Studio as it is.
    var studioPath: StudioPath? {
        switch self {
        case .studio, .publication: return nil
        case .myComics: return .newComic()
        case .path(let path): return StudioPath(path)
        }
    }

    /// As it goes in a sentence: "Loading the studio".
    var title: String {
        switch self {
        case .studio, .path: return "the studio"
        case .myComics: return "My comics"
        case .publication: return "the comic"
        }
    }

    /// The first-party Studio, in the app's one warm session (`StudioSession`).
    var isStudio: Bool {
        if case .publication = self { return false }
        return true
    }
}

/// A destination in a web view with nothing of a browser around it (R77): links follow `StudioNavigationPolicy`, tapped
/// pages outside DreamStream open in an in-app Safari sheet, the page's alerts are native, and there is no back-forward
/// swipe or link preview (`StudioWebController`). The view itself is see-through until the page has loaded, so the
/// workspace's placeholder shows through it. The Studio destinations all show the one session's web view, edge to edge;
/// a publication has a web view of its own. It reads the presentation stack from the environment, so it is shown only
/// inside the stack's layers.
@MainActor
struct WebStudioView: View {
    @StateObject private var web: StudioWebController
    /// The workspace's, for the swipe that takes it away.
    @Environment(WorkspaceSwipe.self) private var swipe: WorkspaceSwipe?
    @Environment(\.scenePhase) private var scenePhase
    @State private var showsProgress = false
    @State private var showsAddingPhotos = false
    @State private var showsPreparingFile = false
    @State private var opened = false
    /// Names this view to the session, and its Safari sheet to the presentation stack, apart from any other web view's.
    @State private var key = UUID()
    private let destination: WebStudioDestination
    private let onOpenPublication: ((URL) -> Bool)?
    private let onLeave: (() -> Void)?
    private let session = StudioSession.shared

    /// `onOpenPublication` receives a comic's reader or share link tapped in the Studio; without one, or when it answers
    /// false, the link opens in an in-app Safari sheet. `onLeave` closes the workspace: the Studio's own way out and
    /// native Back at its start call it.
    init(destination: WebStudioDestination = .studio, onOpenPublication: ((URL) -> Bool)? = nil,
         onLeave: (() -> Void)? = nil) {
        _web = StateObject(wrappedValue: destination.isStudio
            ? StudioSession.shared.web : StudioWebController(destination: destination))
        self.destination = destination
        self.onOpenPublication = onOpenPublication
        self.onLeave = onLeave
    }

    var body: some View {
        ZStack(alignment: .top) {
            page
            status
        }
        .onAppear(perform: open)
        // The session knows for its own web view whether anybody waits.
        .onChange(of: scenePhase == .background) { _, isInBackground in
            if !isStudio { web.isShown = !isInBackground }
        }
        .task(id: web.loading) {
            showsProgress = false
            guard web.loading else { return }
            try? await Task.sleep(for: .seconds(2))
            if !Task.isCancelled { showsProgress = true }
        }
        .task(id: isAddingPhotos) {
            showsAddingPhotos = false
            guard isAddingPhotos else { return }
            try? await Task.sleep(for: .seconds(2))
            if !Task.isCancelled { showsAddingPhotos = true }
        }
        .task(id: isPreparingFile) {
            showsPreparingFile = false
            guard isPreparingFile, (try? await Task.sleep(for: .seconds(2))) != nil else { return }
            showsPreparingFile = true
            AccessibilityNotification.Announcement(Self.preparingFile).post()
        }
        .dsHaptic(.failureShown, trigger: isStudio ? session.downloads.failures : 0)
        .dsHaptic(.pageChosen, trigger: isStudio ? session.selectionHaptics : 0)
        .dsHaptic(.paperTurnCommitted, trigger: isStudio ? session.impactHaptics : 0)
        .dsHaptic(.runAccepted, trigger: isStudio ? session.acceptedRuns : 0)
        .safariSheet(item: $web.safariLink, url: \.url)
        // The Safari sheet, the photo picker, the camera and the share sheets are modals outside the stack; in the
        // workspace they come from the controller that presents the next layer. While one is up, links wait for it to
        // close and nothing is presented over the workspace (R33, app-map bug 15).
        .holdsLinks(while: web.safariLink != nil || (isStudio && session.showsSystemSheet),
                    key: "web.systemSheet." + key.uuidString)
    }

    private var page: some View {
        StudioWebView(controller: web, webViewNumber: web.webViewNumber, onOpenPublication: onOpenPublication,
                      session: isStudio ? session : nil, swipe: swipe, isCovered: web.failure != nil,
                      onRelease: release)
            // The Studio pads itself by the safe area and moves its fields above the keyboard, as it does in Safari.
            .ignoresSafeArea(isStudio ? .all : [])
            .accessibilityHidden(web.failure != nil)
            #if DEBUG && targetEnvironment(simulator)
            .modifier(StudioTestSheet(controller: web))
            #endif
    }

    @ViewBuilder
    private var status: some View {
        if let failure = web.failure {
            failureScreen(failure)
        } else if showsLoadingIndicator {
            ProgressView()
                .padding(8)
                .background(.regularMaterial, in: Capsule())
                .accessibilityLabel("Loading \(destination.title)")
        } else if showsAddingPhotos {
            atWork("Adding your photos…")
        } else if showsPreparingFile {
            atWork(Self.preparingFile)
        }
    }

    private var isStudio: Bool { destination.isStudio }

    private var isAddingPhotos: Bool { isStudio && session.isAddingPhotos }

    private var isPreparingFile: Bool { isStudio && session.isPreparingFile }

    private static let preparingFile = "Preparing your file…"

    /// Once for this view, however often SwiftUI says it appeared.
    private func open() {
        guard !opened else { return }
        opened = true
        if isStudio {
            session.open(destination, by: key, onLeave: onLeave)
        } else {
            web.startIfNeeded()
        }
    }

    private func release() {
        if isStudio { session.close(by: key) }
    }

    /// Progress shows only after 2 s of loading (D15), like the workspace's own placeholder, and never while the Studio
    /// has not painted: that placeholder already shows its own progress and announcement through the see-through web
    /// view, so a second indicator would only repeat it.
    private var showsLoadingIndicator: Bool {
        web.loading && showsProgress && (web.painted || !isStudio)
    }

    private func atWork(_ words: String) -> some View {
        HStack(spacing: 8) {
            ProgressView()
            Text(words)
                .font(.subheadline)
                .foregroundStyle(DSColor.ink)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(.regularMaterial, in: Capsule())
        .accessibilityElement(children: .combine)
    }

    private func failureScreen(_ failure: StudioRecovery.Failure) -> some View {
        ContentUnavailableView {
            Label(failureTitle(failure), systemImage: failure == .offline ? "wifi.slash" : "square.stack")
        } description: {
            Text(failureMessage(failure))
        } actions: {
            if destination.url != nil {
                Button("Try again") { web.retry() }
                    .buttonStyle(OutlineButtonStyle())
                    .accessibilityIdentifier("web.tryAgain")
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        // The swipe that leaves begins in the web view's container, which keeps the page from any other touch meanwhile.
        .background(DSColor.paper.ignoresSafeArea().allowsHitTesting(false))
    }

    private func failureTitle(_ failure: StudioRecovery.Failure) -> String {
        switch failure {
        case .offline: return "You’re offline"
        case .unavailable:
            guard isStudio else { return "Couldn’t open this comic just now" }
            return "Couldn’t open \(comicTitle ?? "the studio") just now"
        }
    }

    private func failureMessage(_ failure: StudioRecovery.Failure) -> String {
        guard isStudio else {
            if destination.url == nil { return "This link doesn’t lead to a published comic." }
            return failure == .offline ? "It opens again once you’re back online." : "Give it another try in a moment."
        }
        switch failure {
        case .offline: return "The studio opens again once you’re back online. Your comics are safe."
        case .unavailable:
            return (comicTitle == nil ? "Your comics are safe." : "It’s as you left it.")
                + " Give it another try in a moment."
        }
    }

    /// The comic the studio was asked for, when My comics has it.
    private var comicTitle: String? { session.place?.myComic?.title }
}
