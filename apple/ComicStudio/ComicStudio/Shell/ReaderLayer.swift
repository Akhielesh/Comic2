import SwiftUI

/// The native reader as a layer of the presentation stack: full screen, over the tabs or over the workspace. With a
/// link it opens that comic; without one it opens the link form (Open shared link, ⌘⇧O). A comic link is its route,
/// without the page, so after the app is ended the reader comes back to the comic at the place it kept (R27).
struct ReaderLayer: Presentable {
    var url: URL?

    var style: PresentationStyle { .cover }
    var route: PresentationRoute? { url.flatMap(PresentationRoute.readerRoute(for:)) }

    func makeContent() -> some View {
        PublishedReaderView(initialURL: url)
            #if DEBUG && targetEnvironment(simulator)
            .environment(\.publicationContent, .simulatorSource)
            #endif
            .onDisappear {
                // Closed before its pages came: opened again to read, it stays quiet.
                if let url, let link = PublishedComicLink(url.absoluteString) {
                    ReadToMeRequest.shared.withdraw(for: link.slug)
                }
            }
    }
}
