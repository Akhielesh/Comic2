import SwiftUI

/// Where published comics come from: the network, or a UI test's script.
struct PublicationNetwork: Sendable {
    var answer: @Sendable (PublishedComicLink) async -> PublishedAnswer
    var artwork: @Sendable (URL) async throws -> Data
    var audio: @Sendable (URL) async throws -> Data
    /// How large a file is, when the server says so.
    var size: @Sendable (URL) async -> Int?

    static let live = Self(
        answer: { await PublishedComicClient.answer($0) },
        artwork: { try await PublishedComicClient.artworkData(at: $0) },
        audio: { try await PublishedComicClient.audioData(at: $0) },
        size: { await PublishedComicClient.size(of: $0) }
    )

    /// The one this launch uses.
    static var current: Self {
        #if DEBUG && targetEnvironment(simulator)
        return simulator
        #else
        return live
        #endif
    }

    #if DEBUG && targetEnvironment(simulator)
    /// COMIC_UI_TEST_PUBLICATION holds the published answer (or `gone`, for one that is not published any more),
    /// COMIC_UI_TEST_ARTWORK and COMIC_UI_TEST_AUDIO every page's and every line's file. With COMIC_UI_TEST_ARTWORK_ONLY
    /// `small` only the pages' small copies are answered. COMIC_UI_TEST_NETWORK `none` has no connection at all.
    static var simulator: Self {
        let environment = ProcessInfo.processInfo.environment
        if environment["COMIC_UI_TEST_NETWORK"] == "none" { return .none }
        guard let json = environment["COMIC_UI_TEST_PUBLICATION"] else { return .live }
        let isGone = json == "gone"
        let data = Data((isGone ? #"{"error":{"message":"Not found","code":"NOT_FOUND"}}"# : json).utf8)
        let artwork = environment["COMIC_UI_TEST_ARTWORK"].flatMap { Data(base64Encoded: $0) }
        let onlySmall = environment["COMIC_UI_TEST_ARTWORK_ONLY"] == "small"
        let audio = environment["COMIC_UI_TEST_AUDIO"].flatMap { Data(base64Encoded: $0) }
        return Self(
            answer: { link in
                let verdict = OfflineVerdict(status: isGone ? 404 : 200, isJSON: true, isSameAddress: true, body: data)
                return PublishedAnswer(data, verdict: verdict, for: link) {
                    if isGone { throw PublishedComicError.inactive }
                }
            },
            artwork: { url in
                guard let artwork, !onlySmall || url.path.hasSuffix("-w480.webp") else {
                    throw PublishedComicError.unavailable
                }
                return artwork
            },
            audio: { _ in
                guard let audio else { throw PublishedComicError.unavailable }
                return audio
            },
            size: { url in url.pathExtension == "wav" ? audio?.count : artwork?.count }
        )
    }

    private static let none = Self(
        answer: { _ in PublishedAnswer(failure: URLError(.notConnectedToInternet)) },
        artwork: { _ in throw URLError(.notConnectedToInternet) },
        audio: { _ in throw URLError(.notConnectedToInternet) },
        size: { _ in nil }
    )
    #endif
}

enum ReadingNotice: Sendable {
    /// They turn a page, come closer to one, choose an edition or try a page again.
    case asksForPage
    /// The files of the pages on screen, in every size, before they are asked for.
    case shows([URL])
    /// A reading aloud has come to a line: the recordings still to be heard in this edition, that line's first.
    case hears(edition: String, recordings: [URL], isMetered: Bool)
    /// It is over or in a pause, or no more recordings come.
    case stopsListening
    /// The system wants memory back.
    case isShortOfMemory
}

/// What the reader and the Library read published comics through. Comics that are kept on this device come from there
/// (`OfflineReading`); the rest comes from the network.
struct PublicationContentSource: Sendable {
    var loadBook: @Sendable (PublishedComicLink) async throws -> PublishedBook
    var loadArtwork: @Sendable (URL) async throws -> Data
    /// The same without a download: nil when the file is not on this device.
    var artworkHere: @Sendable (URL) async -> Data?
    /// A picture that is only looked at (`OfflineReading.glimpse`): on the comic's own page, as a thumbnail, and until a
    /// page's own file is there.
    var loadGlimpse: @Sendable (URL) async throws -> Data
    var loadAudio: @Sendable (URL) async throws -> Data
    /// Fetches pages of the comic being read before they are shown, so they are there without a connection.
    var keepAhead: @Sendable ([URL]) async -> Void
    /// Told at once what the person does in the reader. The links to their own comic's files are renewed only then.
    var noticed: @Sendable (ReadingNotice) -> Void

    static let live = Self(reading: OfflineReading(network: .live))

    init(reading: OfflineReading) {
        loadBook = { try await reading.book($0) }
        loadArtwork = { try await reading.artwork($0) }
        artworkHere = { await reading.artworkHere($0) }
        loadGlimpse = { try await reading.glimpse($0) }
        loadAudio = { try await reading.audio($0) }
        keepAhead = { await reading.keepAhead($0) }
        noticed = { _ in }
    }

    #if DEBUG && targetEnvironment(simulator)
    static var simulatorSource: Self { Self(reading: OfflineReading(network: .simulator)) }
    #endif

    /// The one this launch uses.
    static var current: Self {
        #if DEBUG && targetEnvironment(simulator)
        return simulatorSource
        #else
        return live
        #endif
    }
}

private struct PublicationContentKey: EnvironmentKey {
    static let defaultValue = PublicationContentSource.live
}

extension EnvironmentValues {
    var publicationContent: PublicationContentSource {
        get { self[PublicationContentKey.self] }
        set { self[PublicationContentKey.self] = newValue }
    }
}
