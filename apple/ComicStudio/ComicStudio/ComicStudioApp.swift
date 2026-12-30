import SwiftUI

@main
struct ComicStudioApp: App {
    /// Takes the Home Screen's quick actions, which UIKit gives only to delegates.
    @UIApplicationDelegateAdaptor private var appDelegate: ComicStudioAppDelegate
    @StateObject private var localComics = ComicStore()
    @State private var badges = TabBadges()

    init() {
        #if DEBUG && targetEnvironment(simulator)
        UITestLook.start()
        #endif
        // Before any window: a restored workspace may ask who is signed in straight away.
        AccountSession.shared.start()
        StudioDownloads.removeFiles()
    }

    var body: some Scene {
        // Each window (iPad Split View and Stage Manager, File > New Window on the Mac) gets its own shell, and with
        // it its own presentation stack and saved state (R24, R27); the comics on this device and the badges are
        // the app's.
        WindowGroup {
            window(startsOn: nil)
        }
        .commands {
            AppCommands()
        }
        // The windows of Open in New Window. Links, Handoff and quick actions that need a new window go to the first
        // kind, as it is declared first.
        WindowGroup(for: ComicWindow.self) { comic in
            window(startsOn: comic.wrappedValue)
        }
    }

    private func window(startsOn comic: ComicWindow?) -> some View {
        AppShell(startsOn: comic)
            .environmentObject(localComics)
            .environment(badges)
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
