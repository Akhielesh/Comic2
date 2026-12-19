import SwiftUI

@main
struct ComicStudioApp: App {
    @StateObject private var localComics = ComicStore()
    @State private var presentations = PresentationStack()
    @State private var badges = TabBadges()

    var body: some Scene {
        WindowGroup {
            AppShell()
                .environmentObject(localComics)
                .environment(presentations)
                .environment(badges)
        }
        .commands {
            AppCommands()
        }
    }
}

/// The Handoff activity for a public comic's page and edition (R28).
let publishedComicActivityType = "ai.dreamstreamstudio.comicstudio.read-publication"

extension View {
    /// The URL identifies the public edition and page without sending account or session data.
    func publishedComicActivity(_ url: URL?) -> some View {
        userActivity(publishedComicActivityType, element: url) { currentURL, activity in
            activity.title = "Read a DreamStream comic"
            activity.webpageURL = currentURL
            activity.isEligibleForHandoff = true
            activity.isEligibleForSearch = false
            activity.isEligibleForPublicIndexing = false
        }
    }
}
