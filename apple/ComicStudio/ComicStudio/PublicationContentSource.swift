import SwiftUI

/// Where published comics come from: the network, or a UI test's script.
struct PublicationNetwork: Sendable {
    var answer: @Sendable (PublishedComicLink) async -> PublishedAnswer
    var artwork: @Sendable (URL) async throws -> Data
    var audio: @Sendable (URL) async throws -> Data
    /// How large a file is, when the server says so.
    var size: @Sendable (URL) async -> Int?
    /// A page's file before the page is shown, only over a connection that costs nothing; nil where that is no matter.
    var artworkAhead: (@Sendable (URL) async throws -> Data)?

    static let live = Self(
        answer: { await PublishedComicClient.answer($0) },
        artwork: { try await PublishedComicClient.artworkData(at: $0) },
        audio: { try await PublishedComicClient.audioData(at: $0) },
        size: { await PublishedComicClient.size(of: $0) },
        artworkAhead: { try await PublishedComicClient.artworkData(at: $0, isAhead: true) }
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
    /// COMIC_UI_TEST_PUBLICATION holds the published answer (or `gone`, for one that is not published any more).
    /// COMIC_UI_TEST_PUBLICATIONS holds answers by slug instead (`{"<slug>": [<answer>, "gone"]}`): each request takes the
    /// next one and the last one stays, so a test sees how often a link was asked for. A slug without any is gone.
    /// COMIC_UI_TEST_ARTWORK and COMIC_UI_TEST_AUDIO every page's and every line's file. With COMIC_UI_TEST_ARTWORK_ONLY
    /// `small` only the pages' small copies are answered. COMIC_UI_TEST_ARTWORK_FAILS (`<part of a name>:6`) refuses the
    /// files with that name the first six times they are asked for. COMIC_UI_TEST_ARTWORK_LATE (`<part of a name>`) keeps
    /// them on their way, small copies included, until the test lets them come (`LateArtwork`). COMIC_UI_TEST_NETWORK
    /// `none` has no connection at all.
    static var simulator: Self {
        let environment = ProcessInfo.processInfo.environment
        if environment["COMIC_UI_TEST_NETWORK"] == "none" { return .none }
        let script = PublicationScript.shared
        let json = environment["COMIC_UI_TEST_PUBLICATION"]
        guard script != nil || json != nil else { return .live }
        let everyAnswer = json.flatMap { $0 == "gone" ? nil : Data($0.utf8) }
        let artwork = environment["COMIC_UI_TEST_ARTWORK"].flatMap { Data(base64Encoded: $0) }
        let onlySmall = environment["COMIC_UI_TEST_ARTWORK_ONLY"] == "small"
        let audio = environment["COMIC_UI_TEST_AUDIO"].flatMap { Data(base64Encoded: $0) }
        return Self(
            answer: { link in
                let published = script.map { $0.next(for: link.slug) } ?? everyAnswer
                let isGone = published == nil
                let data = published ?? Data(#"{"error":{"message":"Not found","code":"NOT_FOUND"}}"#.utf8)
                let verdict = OfflineVerdict(status: isGone ? 404 : 200, isJSON: true, isSameAddress: true, body: data)
                return PublishedAnswer(data, verdict: verdict, for: link) {
                    if isGone { throw PublishedComicError.inactive }
                }
            },
            artwork: { url in
                try await LateArtwork.shared?.arrives(url)
                guard let artwork, !onlySmall || url.path.hasSuffix("-w480.webp"),
                      FailingArtwork.shared?.fails(url) != true else {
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

    /// A page whose picture does not come until it has been asked for often enough.
    private final class FailingArtwork: @unchecked Sendable {
        static let shared = ProcessInfo.processInfo.environment["COMIC_UI_TEST_ARTWORK_FAILS"].map(FailingArtwork.init)
        private let lock = NSLock()
        private let name: String
        private var left: Int

        init(_ rule: String) {
            let parts = rule.split(separator: ":").map(String.init)
            guard parts.count == 2, let times = Int(parts[1]) else {
                fatalError("COMIC_UI_TEST_ARTWORK_FAILS is not a part of a name and a number.")
            }
            name = parts[0]
            left = times
        }

        func fails(_ url: URL) -> Bool {
            guard url.lastPathComponent.contains(name) else { return false }
            return lock.withLock {
                guard left > 0 else { return false }
                left -= 1
                return true
            }
        }
    }

    /// A page whose picture is on its way until `ai.dreamstreamstudio.comicstudio.artwork` is posted to the simulator, as
    /// UITestLook hears of a new look: a time in seconds could be over before a busy Mac has looked at the page.
    private final class LateArtwork: @unchecked Sendable {
        static let shared = ProcessInfo.processInfo.environment["COMIC_UI_TEST_ARTWORK_LATE"].map(LateArtwork.init)
        private let lock = NSLock()
        private let name: String
        private var isHeld = true

        init(_ name: String) {
            self.name = name
            CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(), nil, { _, _, _, _, _ in
                LateArtwork.shared?.letGo()
            }, "ai.dreamstreamstudio.comicstudio.artwork" as CFString, nil, .deliverImmediately)
        }

        func arrives(_ url: URL) async throws {
            guard url.lastPathComponent.contains(name) else { return }
            while lock.withLock({ isHeld }) { try await Task.sleep(for: .milliseconds(200)) }
        }

        private func letGo() {
            lock.withLock { isHeld = false }
        }
    }

    /// The answers by slug, for as long as the app runs.
    private final class PublicationScript: @unchecked Sendable {
        static let shared = ProcessInfo.processInfo.environment["COMIC_UI_TEST_PUBLICATIONS"].map(PublicationScript.init)
        private let lock = NSLock()
        /// Nil is an answer too: gone.
        private var answers: [String: [Data?]]

        init(_ json: String) {
            guard let script = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: [Any]] else {
                fatalError("COMIC_UI_TEST_PUBLICATIONS is not a list of answers by slug.")
            }
            answers = script.mapValues { list in
                list.map { $0 is String ? nil : try? JSONSerialization.data(withJSONObject: $0) }
            }
        }

        func next(for slug: String) -> Data? {
            lock.withLock {
                guard let list = answers[slug], let answer = list.first else { return nil }
                if list.count > 1 { answers[slug] = Array(list.dropFirst()) }
                return answer
            }
        }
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
    var keepAhead: @Sendable (ReaderAheadWork) async -> Void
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
