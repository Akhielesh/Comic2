import SwiftUI

/// What a web view shows, by trust level (D8): the signed-in Studio and its dashboard, or a comic's public reader in its
/// original layout.
enum WebStudioDestination {
    case studio, myComics, publication(URL)

    var url: URL? {
        switch self {
        case .studio: return URL(string: "https://comics.dreamstreamstudio.ai/")
        case .myComics: return URL(string: "https://comics.dreamstreamstudio.ai/?view=dashboard")
        case .publication(let webURL): return PublishedComicLink(webURL.absoluteString)?.url
        }
    }

    var title: String {
        switch self {
        case .studio: return "Studio"
        case .myComics: return "My comics"
        case .publication: return "Comic reader"
        }
    }

    /// Whether this destination opens over a placeholder of its own until its first page has loaded: the Studio opens
    /// in the workspace cover (P2a), whose placeholder (the studio's name, "Opening…", progress after 2 s, and one
    /// VoiceOver announcement) shows through the see-through web view. The other destinations open over nothing.
    var opensOverPlaceholder: Bool {
        if case .studio = self { return true }
        return false
    }
}

/// A destination in a web view with nothing of a browser around it (R77): links follow `StudioNavigationPolicy`, tapped
/// pages outside DreamStream open in an in-app Safari sheet, the page's alerts are native, and there is no back-forward
/// swipe or link preview (`StudioWebController`). The view itself is see-through until the page has loaded, so the
/// workspace's placeholder shows through it. P3b moves the Studio to one warm session; this view and its initializer stay.
/// It reads the presentation stack from the environment, so it is shown only inside the stack's layers.
@MainActor
struct WebStudioView: View {
    @StateObject private var web: StudioWebController
    @State private var showsProgress = false
    /// Names this view's Safari sheet to the presentation stack, apart from any other web view's.
    @State private var safariSheetKey = "web.safariSheet." + UUID().uuidString
    private let onOpenPublication: ((URL) -> Void)?

    /// `onOpenPublication` receives a comic's reader or share link tapped in the Studio; without one, the link opens in
    /// an in-app Safari sheet until the native reader takes it (P9).
    init(destination: WebStudioDestination = .studio, onOpenPublication: ((URL) -> Void)? = nil) {
        _web = StateObject(wrappedValue: StudioWebController(destination: destination))
        self.onOpenPublication = onOpenPublication
    }

    var body: some View {
        ZStack(alignment: .top) {
            StudioWebView(controller: web, onOpenPublication: onOpenPublication)
                #if DEBUG && targetEnvironment(simulator)
                .modifier(StudioTestSheet(controller: web))
                #endif
            if let failure = web.loadError {
                ContentUnavailableView {
                    Label("\(web.destination.title) couldn’t load", systemImage: "exclamationmark.circle")
                } description: {
                    Text(failure)
                } actions: {
                    if web.destination.url != nil {
                        Button("Try again") { web.retry() }
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(.background)
            } else if showsLoadingIndicator {
                ProgressView()
                    .padding(8)
                    .background(.regularMaterial, in: Capsule())
                    .accessibilityLabel("Loading \(web.destination.title)")
            }
        }
        .task(id: web.loading) {
            showsProgress = false
            guard web.loading else { return }
            try? await Task.sleep(for: .seconds(2))
            if !Task.isCancelled { showsProgress = true }
        }
        .sheet(item: $web.safariLink) { link in
            SafariSheet(url: link.url) { web.safariLink = nil }
                .ignoresSafeArea()
        }
        // The Safari sheet is a modal outside the stack; in the workspace it comes from the controller that presents
        // the next layer. While it is up, links wait for it to close and nothing is presented over the workspace (R33,
        // app-map bug 15).
        .holdsLinks(while: web.safariLink != nil, key: safariSheetKey)
    }

    /// Progress shows only after 2 s of loading (D15), like the workspace's own placeholder, and never during the first
    /// load of a destination that opens over a placeholder (`opensOverPlaceholder`): that placeholder already shows its
    /// own progress and announcement through the see-through web view, so a second indicator would only repeat it. Once
    /// the page has painted over the placeholder, later loads show this one.
    private var showsLoadingIndicator: Bool {
        web.loading && showsProgress && (web.painted || !web.destination.opensOverPlaceholder)
    }
}
