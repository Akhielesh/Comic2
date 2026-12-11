import SwiftUI

@main
struct ComicStudioApp: App {
    @StateObject private var localComics = ComicStore()

    var body: some Scene {
        WindowGroup {
            WorkspaceView()
                .environmentObject(localComics)
        }
    }
}

private struct WorkspaceView: View {
    private enum Section: String { case library, myComics, studio, onDevice }

    private struct ReaderDestination: Identifiable {
        let id = UUID()
        var url: URL?
    }

    @SceneStorage("comicStudio.workspace") private var selection = Section.library
    @EnvironmentObject private var localComics: ComicStore
    @State private var reader: ReaderDestination?
    @State private var newDraft: Comic?

    var body: some View {
        tabs
            .comicEditor(item: $newDraft) {
                selection = .onDevice
            }
            .fullScreenCover(item: $reader) { destination in
                PublishedReaderView(initialURL: destination.url)
                    #if DEBUG && targetEnvironment(simulator)
                    .environment(\.publicationContent, .simulatorSource)
                    #endif
                    .id(destination.id)
            }
            .onOpenURL(perform: openComic)
            .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                if let url = activity.webpageURL { openComic(url) }
            }
            .onContinueUserActivity(comicReadingActivity) { activity in
                if let url = activity.webpageURL { openComic(url) }
            }
    }

    @ViewBuilder private var tabs: some View {
        if #available(iOS 18.0, macCatalyst 18.0, *) {
            TabView(selection: $selection) {
                Tab("Library", systemImage: "books.vertical", value: Section.library) { library }
                Tab("My comics", systemImage: "person.crop.square", value: Section.myComics) { MyComicsView() }
                Tab("Studio", systemImage: "pencil.and.outline", value: Section.studio) { WebStudioView() }
                Tab("On device", systemImage: "internaldrive", value: Section.onDevice) { LibraryView() }
            }
            .tabViewStyle(.sidebarAdaptable)
        } else {
            TabView(selection: $selection) {
                library
                    .tabItem { Label("Library", systemImage: "books.vertical") }
                    .tag(Section.library)
                MyComicsView()
                    .tabItem { Label("My comics", systemImage: "person.crop.square") }
                    .tag(Section.myComics)
                WebStudioView()
                    .tabItem { Label("Studio", systemImage: "pencil.and.outline") }
                    .tag(Section.studio)
                LibraryView()
                    .tabItem { Label("On device", systemImage: "internaldrive") }
                    .tag(Section.onDevice)
            }
        }
    }

    private var library: some View {
        DreamStreamLibrary(
            onOpen: openComic,
            onPaste: { reader = ReaderDestination(url: nil) },
            onCreate: { newDraft = localComics.newComic() }
        )
    }

    private func openComic(_ url: URL) {
        guard let link = PublishedComicLink(url.absoluteString) else { return }
        selection = .library
        reader = ReaderDestination(url: link.url)
    }
}

private let comicReadingActivity = "ai.dreamstreamstudio.comicstudio.read-publication"

extension View {
    /// The URL identifies the public edition and page without sending account or session data.
    func publishedComicActivity(_ url: URL?) -> some View {
        userActivity(comicReadingActivity, element: url) { currentURL, activity in
            activity.title = "Read a DreamStream comic"
            activity.webpageURL = currentURL
            activity.isEligibleForHandoff = true
            activity.isEligibleForSearch = false
            activity.isEligibleForPublicIndexing = false
        }
    }
}
