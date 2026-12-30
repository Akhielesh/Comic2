import Foundation

/// One picture or recording of the person's own comic, by its name in the answer's document. The name is a key to the
/// link that opens it for a few minutes (`OwnComicLinks`), and stays the same as long as the picture does.
public struct OwnComicFile: Hashable, Sendable {
    /// "pub/own…/page-….webp".
    public let name: String

    private static let pattern =
        #"^pub/own[a-f0-9]{19}/(?:audio-[a-f0-9]{12}\.wav|[A-Za-z0-9_-]+\.(?:webp|png|jpg|jpeg))\z"#
    private static let scheme = "dreamstream-own:///"

    public init?(_ name: String) {
        guard name.range(of: Self.pattern, options: .regularExpression) != nil else { return nil }
        self.name = name
    }

    public init?(address: URL) {
        let text = address.absoluteString
        guard text.hasPrefix(Self.scheme) else { return nil }
        self.init(String(text.dropFirst(Self.scheme.count)))
    }

    /// What the app calls it by, in the place of a web address. It leads nowhere outside the app.
    public var address: URL {
        guard let url = URL(string: Self.scheme + name) else { preconditionFailure("A checked name is part of a URL.") }
        return url
    }

    public var isRecording: Bool { name.hasSuffix(".wav") }

    /// All files of one comic share it.
    public var key: Substring { name.split(separator: "/")[1] }
}

/// The person's own comic as the server gives it to read (docs/ios/README.md § 2.1): the document in the public
/// snapshot's shape, and the links that open its pictures for a few minutes. It is held in memory only.
public struct OwnComicManifest: Sendable {
    public struct Comic: Decodable, Equatable, Sendable {
        public let id: String
        public let title: String
        public let description: String
        public let aspect: String?
        /// Pages the comic is planned to have.
        public let pageCount: Int
        /// Pages with a picture to show.
        public let drawnPages: Int
        /// The comic's own language first, then every edition, drafts too.
        public let languages: [String]
        public let defaultLang: String
        /// The answer cannot carry what the web's reader shows of it.
        public let webOnly: Bool
    }

    public struct Unreadable: Error, Equatable {
        public init() {}
    }

    /// Changes exactly when the comic does, never with the links.
    public let version: String
    public let comic: Comic
    /// The server takes reports about this comic's pictures. One that does not say so takes none.
    public let takesReports: Bool
    /// As it came, for whoever reads the document.
    public let answer: Data
    let urls: [String: Redacted<URL>]

    /// Nil for an answer of a form this version of the app does not know, which only the web's reader can show.
    public init?(answer: Data) throws {
        struct Form: Decodable { let v: Int }
        struct Reports: Decodable { let reports: Bool }
        struct Envelope: Decodable {
            let version: String
            let comic: Comic
            let urls: [String: String]
        }
        guard let form = try? JSONDecoder().decode(Form.self, from: answer) else { throw Unreadable() }
        guard form.v == 1 else { return nil }
        guard let envelope = try? JSONDecoder().decode(Envelope.self, from: answer), !envelope.version.isEmpty else {
            throw Unreadable()
        }
        version = envelope.version
        comic = envelope.comic
        // On its own, so an odd value never costs the comic.
        takesReports = (try? JSONDecoder().decode(Reports.self, from: answer))?.reports ?? false
        self.answer = answer
        urls = envelope.urls.reduce(into: [:]) { known, entry in
            guard OwnComicFile(entry.key) != nil, let url = Self.link(entry.value) else { return }
            known[entry.key] = Redacted(url)
        }
    }

    /// Whether this answer opens the file with that name.
    public func opens(_ name: String) -> Bool { urls[name] != nil }

    /// A signed link of the storage DreamStream's comics are in; nil for any other address.
    static func link(_ text: String) -> URL? {
        guard let parts = URLComponents(string: text), parts.scheme?.lowercased() == "https",
              parts.host?.lowercased() == ComicCatalogAPI.origin.host, parts.port == nil,
              parts.user == nil, parts.password == nil,
              parts.percentEncodedPath.hasPrefix("/storage/v1/object/sign/"),
              parts.queryItems?.contains(where: { $0.name == "token" && $0.value?.isEmpty == false }) == true else {
            return nil
        }
        return parts.url
    }
}

/// The links of one answer. The server gives them for a few minutes, so they are used while the answer is under two
/// minutes old, by a clock that also runs while the device sleeps.
public struct OwnComicLinks: Sendable {
    public static let life = Duration.seconds(120)

    /// The edition whose recordings were asked for.
    public let audio: String?
    private let urls: [String: Redacted<URL>]
    private let since: ContinuousClock.Instant
    private var refused: Set<String> = []

    public init(_ manifest: OwnComicManifest, audio: String? = nil, since: ContinuousClock.Instant) {
        self.audio = audio
        urls = manifest.urls
        self.since = since
    }

    public func isFresh(at now: ContinuousClock.Instant) -> Bool { since.duration(to: now) < Self.life }

    /// The link to use now. Nil means that the links have to be asked for again: they are old, this one did not come, or
    /// the storage has refused it.
    public func link(to file: OwnComicFile, at now: ContinuousClock.Instant) -> Redacted<URL>? {
        isFresh(at: now) && !refused.contains(file.name) ? urls[file.name] : nil
    }

    /// Whether the storage's answer says that the link is of no use, rather than that something is wrong just now.
    public static func isRefusal(_ status: Int) -> Bool { [400, 401, 403, 404].contains(status) }

    public mutating func refuse(_ file: OwnComicFile) { refused.insert(file.name) }
    public func hasRefused(_ file: OwnComicFile) -> Bool { refused.contains(file.name) }
}

/// Leave to ask the server for new links once. The reader asks again for a picture by itself, after a moment and when a
/// connection is back, and none of that may wake the server: only what the person does gives a permit, such as turning a
/// page, coming closer to it or tapping Try again. It counts for the pages on screen, not for those that are only made
/// ready. A reading aloud that they started is leave of its own, for as long as it lasts.
public final class OwnReadingPermit: @unchecked Sendable {
    public static let life = Duration.seconds(30)

    private let lock = NSLock()
    private let now: @Sendable () -> ContinuousClock.Instant
    private var given: ContinuousClock.Instant?
    private var onScreen: Set<OwnComicFile> = []
    private var heard: OwnListening?

    public init(now: @escaping @Sendable () -> ContinuousClock.Instant = { ContinuousClock.now }) {
        self.now = now
    }

    public func give() {
        lock.withLock { given = now() }
    }

    /// The files of the pages on screen, before they are asked for.
    public func show(_ files: Set<OwnComicFile>) {
        lock.withLock { onScreen = files }
    }

    /// The reading aloud that is on; nil once it is over.
    public var listening: OwnListening? { lock.withLock { heard } }
    public func listen(to listening: OwnListening?) {
        lock.withLock { heard = listening }
    }

    /// Spends the permit, if there is one for this file.
    public func take(for file: OwnComicFile) -> Bool {
        lock.withLock {
            guard let given, onScreen.contains(file) else { return false }
            self.given = nil
            return given.duration(to: now()) < Self.life
        }
    }
}
