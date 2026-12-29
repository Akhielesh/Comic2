import AppIntents

// The App Shortcuts that name a comic (EXPERIENCE § 2.9). Like the others they only open something: a published comic in
// the reader, one of the person's own in the Studio, where nothing starts by itself.

struct OpenComicIntent: OpenIntent {
    static let title: LocalizedStringResource = "Open a comic"
    static let description = IntentDescription("Opens a Studio Original, a comic you read here or one of your own.")
    static let openAppWhenRun: Bool = true

    @Parameter(title: "Comic", requestValueDialog: "Which comic?")
    var target: ComicEntity

    static var parameterSummary: some ParameterSummary {
        Summary("Open \(\.$target)")
    }

    @MainActor
    func perform() async throws -> some IntentResult {
        if let comic = FoundComic(id: target.id) { WaysIn.shared.ask(for: comic, aloud: false) }
        return .result()
    }
}

struct ReadComicToMeIntent: AppIntent {
    static let title: LocalizedStringResource = "Read a comic to me"
    static let description = IntentDescription("Reads the comic you choose aloud, from the page you left.")
    static let openAppWhenRun: Bool = true

    @Parameter(title: "Comic", requestValueDialog: "Which comic?")
    var comic: ComicEntity

    static var parameterSummary: some ParameterSummary {
        Summary("Read \(\.$comic) to me")
    }

    @MainActor
    func perform() async throws -> some IntentResult {
        if let chosen = FoundComic(id: comic.id) { WaysIn.shared.ask(for: chosen, aloud: true) }
        return .result()
    }
}
