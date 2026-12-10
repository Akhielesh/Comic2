import SwiftUI

@main
@MainActor
struct ComicStudioApp: App {
    @StateObject private var store = ComicStore()

    var body: some Scene {
        WindowGroup {
            WorkspaceView()
                .environmentObject(store)
                .tint(StudioTheme.accent)
                .preferredColorScheme(.light)
                .alert("Comic Studio", isPresented: Binding(
                    get: { store.errorMessage != nil },
                    set: { if !$0 { store.errorMessage = nil } }
                )) {
                    Button("OK") { store.errorMessage = nil }
                } message: {
                    Text(store.errorMessage ?? "")
                }
        }
    }
}

@MainActor
private struct WorkspaceView: View {
    private enum Section: Hashable {
        case library, studio
    }

    @SceneStorage("comicStudio.workspace") private var workspace = "library"

    private var selection: Binding<Section> {
        Binding(
            get: { workspace == "studio" ? .studio : .library },
            set: { workspace = $0 == .studio ? "studio" : "library" }
        )
    }

    var body: some View {
        if #available(iOS 18.0, macCatalyst 18.0, *) {
            TabView(selection: selection) {
                Tab("Library", systemImage: "books.vertical", value: Section.library) {
                    LibraryView()
                }
                Tab("Studio", systemImage: "pencil.and.outline", value: Section.studio) {
                    StudioView()
                }
            }
            .tabViewStyle(.sidebarAdaptable)
        } else {
            TabView(selection: selection) {
                LibraryView()
                    .tabItem { Label("Library", systemImage: "books.vertical") }
                    .tag(Section.library)
                StudioView()
                    .tabItem { Label("Studio", systemImage: "pencil.and.outline") }
                    .tag(Section.studio)
            }
        }
    }
}
