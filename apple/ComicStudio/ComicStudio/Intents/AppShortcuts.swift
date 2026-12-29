import AppIntents

// App Shortcuts (EXPERIENCE § 2.9), for Siri, Spotlight, the Shortcuts app and the Action button. Each one opens the app
// and asks its window for a place, as the Home Screen's quick actions do. None spends, approves or publishes. The two
// that name a comic are in `ComicIntents.swift`.

struct ContinueReadingIntent: AppIntent {
    static let title: LocalizedStringResource = "Continue reading"
    static let description = IntentDescription("Opens the comic you read last at the page you left, or the Library.")
    static let openAppWhenRun: Bool = true

    @MainActor
    func perform() async throws -> some IntentResult {
        WaysIn.shared.ask(.continueReading)
        return .result()
    }
}

struct OpenLibraryIntent: AppIntent {
    static let title: LocalizedStringResource = "Open the Library"
    static let description = IntentDescription("Opens the Library of published comics.")
    static let openAppWhenRun: Bool = true

    @MainActor
    func perform() async throws -> some IntentResult {
        WaysIn.shared.ask(.library)
        return .result()
    }
}

struct ReadToMeIntent: AppIntent {
    static let title: LocalizedStringResource = "Read to me"
    static let description = IntentDescription("Reads the comic you are reading aloud, from the page you are on.")
    static let openAppWhenRun: Bool = true

    @MainActor
    func perform() async throws -> some IntentResult {
        WaysIn.shared.ask(.readToMe)
        return .result()
    }
}

struct ComicStudioShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: ContinueReadingIntent(),
            phrases: [
                "Continue reading in \(.applicationName)",
                "Continue my comic in \(.applicationName)"
            ],
            shortTitle: "Continue reading",
            systemImageName: "book"
        )
        AppShortcut(
            intent: OpenLibraryIntent(),
            phrases: [
                "Open the \(.applicationName) Library",
                "Open the Library in \(.applicationName)"
            ],
            shortTitle: "Open the Library",
            systemImageName: "books.vertical"
        )
        AppShortcut(
            intent: ReadToMeIntent(),
            phrases: [
                "Read to me in \(.applicationName)",
                "Read my comic aloud in \(.applicationName)"
            ],
            shortTitle: "Read to me",
            systemImageName: "speaker.wave.2"
        )
        AppShortcut(
            intent: OpenComicIntent(),
            phrases: [
                "Open \(\.$target) in \(.applicationName)",
                "Open a comic in \(.applicationName)"
            ],
            shortTitle: "Open a comic",
            systemImageName: "book.closed"
        )
        AppShortcut(
            intent: ReadComicToMeIntent(),
            phrases: [
                "Read \(\.$comic) to me in \(.applicationName)",
                "Read \(\.$comic) aloud in \(.applicationName)",
                "Read a comic to me in \(.applicationName)"
            ],
            shortTitle: "Read a comic to me",
            systemImageName: "headphones"
        )
    }
}
