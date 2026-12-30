import Foundation

/// The creators a person has blocked, as their account says it. Each is known by the comic they were blocked over and by
/// the comics that go with them. Who they are is not part of the answer, and there is no place for it here.
public struct BlockedCreators: Equatable, Sendable {
    public struct Entry: Codable, Hashable, Identifiable, Sendable {
        /// The account's name for the block, not for the creator.
        public let id: String
        /// The comic they were blocked over.
        public let title: String
        /// Their public comics.
        public let slugs: [String]

        public init(id: String, title: String, slugs: [String]) {
            self.id = id
            self.title = title
            self.slugs = slugs
        }

        /// A creator can have their byline off, so they are named by the comic.
        public var name: String { "The" + nameInSentence.dropFirst(3) }
        public var nameInSentence: String { "the creator of " + (title.isEmpty ? "a comic" : title) }

        private static let mark = "comic:"

        /// A block that was made while the list could not be read again: all that is known of it is the comic.
        static func unlisted(_ slug: String, title: String) -> Entry {
            Entry(id: mark + slug, title: title, slugs: [slug])
        }

        var isListed: Bool { !id.hasPrefix(Self.mark) }
    }

    public struct Unreadable: Error, Equatable {}

    public private(set) var entries: [Entry]

    /// What was kept, checked again.
    public init(_ entries: [Entry] = []) {
        var seen = Set<String>()
        self.entries = entries.compactMap { entry in
            guard !entry.id.isEmpty, seen.insert(entry.id).inserted else { return nil }
            return Entry(id: entry.id, title: Self.cleaned(entry.title), slugs: entry.slugs.filter(Self.canLeave))
        }
    }

    /// A Studio Original is nobody's to block, so no list takes one away: its own menu has no way to bring it back.
    private static func canLeave(_ slug: String) -> Bool {
        LibraryComic.isSlug(slug) && !ReportSubject(slug: slug, title: "").isOriginal
    }

    /// One entry that cannot be read costs none of the others, and nothing else the answer may hold is taken from it.
    public init(answer: Data) throws {
        let known: [Candidate?]?
        do {
            // A list of nothing can come as null.
            known = try JSONDecoder().decode([Candidate?]?.self, from: answer)
        } catch {
            throw Unreadable()
        }
        self.init((known ?? []).compactMap { $0?.entry })
    }

    /// Every comic that is not shown because of its creator.
    public var ids: Set<String> { Set(entries.flatMap(\.slugs)) }

    public func entry(over slug: String) -> Entry? { entries.first { $0.slugs.contains(slug) } }

    mutating func add(_ entry: Entry) { entries.insert(entry, at: 0) }
    mutating func remove(_ entry: Entry) { entries.removeAll { $0.id == entry.id } }

    /// On one line, and no longer than a title is.
    private static func cleaned(_ title: String) -> String {
        String(title.split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(200))
    }

    private struct Candidate: Decodable {
        let entry: Entry?

        private enum Key: String, CodingKey { case id, title, slugs }

        private struct Slug: Decodable {
            let value: String?
            init(from decoder: Decoder) throws { value = try? decoder.singleValueContainer().decode(String.self) }
        }

        init(from decoder: Decoder) throws {
            guard let fields = try? decoder.container(keyedBy: Key.self),
                  let id = (try? fields.decode(String.self, forKey: .id))
                      ?? (try? fields.decode(Int.self, forKey: .id)).map(String.init),
                  id.range(of: #"^[A-Za-z0-9-]{1,64}\z"#, options: .regularExpression) != nil else {
                entry = nil
                return
            }
            let slugs = (try? fields.decode([Slug?].self, forKey: .slugs)) ?? []
            entry = Entry(id: id, title: (try? fields.decode(String.self, forKey: .title)) ?? "",
                          slugs: slugs.compactMap { $0?.value })
        }
    }
}

/// What a comic's menu offers about its creator.
public enum BlockOffer: Equatable, Sendable {
    /// A block belongs to an account.
    case signIn
    case block
    case unblock(BlockedCreators.Entry)
}

/// Blocking, as far as this device knows it: whether the server can do it at all, and whom the person has blocked.
public struct CreatorBlocking: Equatable, Sendable {
    /// The server has said that it can. Nothing about blocking is on screen before.
    public private(set) var isOffered: Bool
    /// Nil until the account has answered.
    public private(set) var list: BlockedCreators?

    public init(isOffered: Bool = false, list: BlockedCreators? = nil) {
        self.isOffered = isOffered
        self.list = list
    }

    public var ids: Set<String> { list?.ids ?? [] }

    /// Whether Account has the page. Somebody who has blocked a creator can always see that.
    public var hasPage: Bool { isOffered || list?.entries.isEmpty == false }

    /// Nil where nothing can be done: a Studio Original and the person's own comic have nobody to block.
    public func offer(for slug: String, isSignedIn: Bool, isOwn: Bool) -> BlockOffer? {
        guard isOffered, !isOwn, !ReportSubject(slug: slug, title: "").isOriginal else { return nil }
        guard isSignedIn else { return .signIn }
        return list?.entry(over: slug).map { .unblock($0) } ?? .block
    }

    public mutating func took(_ list: BlockedCreators) {
        isOffered = true
        self.list = list
    }

    /// The list did not come. A server without the function offers nothing; any other failure says nothing about that.
    /// Whom the person has blocked stays known in either case.
    public mutating func missed(_ error: any Error) {
        if (error as? APIFailure)?.status == 404 { isOffered = false }
    }

    /// Signed out, only that much can be found out.
    public mutating func learned(isOffered: Bool) { self.isOffered = isOffered }

    /// The server did what was asked, and the list could not be read again to show it.
    mutating func believe(_ wish: BlockWish) {
        var list = self.list ?? BlockedCreators()
        switch wish {
        case .block(let slug, let title): list.add(.unlisted(slug, title: title))
        case .unblock(let entry): list.remove(entry)
        }
        self.list = list
    }

    func fulfils(_ wish: BlockWish) -> Bool {
        guard let list else { return false }
        switch wish {
        case .block(let slug, _): return list.entry(over: slug) != nil
        case .unblock(let entry) where entry.isListed: return !list.entries.contains { $0.id == entry.id }
        case .unblock(let entry): return entry.slugs.allSatisfy { list.entry(over: $0) == nil }
        }
    }
}

/// What a person asks for about a comic's creator.
public enum BlockWish: Equatable, Sendable {
    case block(slug: String, title: String)
    case unblock(BlockedCreators.Entry)
}

/// What came of it.
public enum BlockOutcome: Equatable, Sendable {
    case done
    /// Nothing was sent.
    case needsConnection
    /// The server will not block this comic's creator, however often it is asked: the comic is the person's own, or it is
    /// not public any more.
    case refused
    /// Nothing has changed.
    case failed
}

/// The words around a block (EXPERIENCE § 4.4).
public enum BlockWords {
    public static let block = "Block this creator"
    public static let unblock = "Unblock this creator"
    public static let signIn = "Sign in to block a creator"
    public static let question = "Block this creator?"
    public static let blocked = "Creator blocked"
    public static let unblocked = "Creator unblocked"
    public static let empty = "You haven’t blocked anyone."
    public static let notLoaded = "Couldn’t load blocked creators."
    public static let notLoadedOffline = "You’re offline. Blocked creators show here once you connect."

    public static func detail(_ title: String) -> String {
        "You won’t see comics from the creator of \(title) again. They aren’t told."
    }

    /// Nil when it was done.
    public static func problem(_ outcome: BlockOutcome, with wish: BlockWish) -> String? {
        switch (outcome, wish) {
        case (.done, _): return nil
        case (.needsConnection, .block): return "Blocking needs a connection."
        case (.needsConnection, .unblock): return "Unblocking needs a connection."
        case (.refused, _): return "You can’t block the creator of this comic."
        case (.failed, _): return "That didn’t go through. Try again."
        }
    }
}

/// The copy of the list on this device, for reading offline and for the first screen after a launch. It belongs to one
/// person: for anybody else it is deleted instead of read.
public struct BlockedCreatorsFile: Sendable {
    private struct Kept: Codable {
        let person: String
        let entries: [BlockedCreators.Entry]
    }

    private let folder: URL
    private var file: URL { folder.appendingPathComponent("blocked.json") }

    #if os(iOS)
    private static let writing: Data.WritingOptions = [.atomic, .completeFileProtectionUntilFirstUserAuthentication]
    #else
    private static let writing: Data.WritingOptions = [.atomic]
    #endif

    /// A folder of its own: `wipe` removes all of it.
    public init(folder: URL) {
        self.folder = folder
    }

    public func read(for person: String) -> BlockedCreators? {
        guard let data = try? Data(contentsOf: file) else { return nil }
        guard let kept = try? JSONDecoder().decode(Kept.self, from: data), kept.person == person else {
            wipe()
            return nil
        }
        return BlockedCreators(kept.entries)
    }

    public func write(_ list: BlockedCreators, for person: String) {
        guard let data = try? JSONEncoder().encode(Kept(person: person, entries: list.entries)) else { return }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try? data.write(to: file, options: Self.writing)
    }

    public func wipe() {
        try? FileManager.default.removeItem(at: folder)
    }
}
