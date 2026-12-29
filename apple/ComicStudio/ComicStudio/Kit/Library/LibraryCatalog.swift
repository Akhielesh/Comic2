import Foundation

/// A series or a collection the public catalog lists: its title and its issues, in their order. The Library shows the
/// issues it also has as comics.
public struct LibrarySeries: Codable, Hashable, Identifiable, Sendable {
    public struct Issue: Codable, Hashable, Sendable {
        public let comic: String
        public let number: Int

        public init(comic: String, number: Int) {
            self.comic = comic
            self.number = number
        }
    }

    public let id: String
    public let title: String
    /// A collection's stories have no issue numbers.
    public let isCollection: Bool
    public let issues: [Issue]

    public init(id: String, title: String, isCollection: Bool, issues: [Issue]) {
        self.id = id
        self.title = title
        self.isCollection = isCollection
        self.issues = issues
    }
}

/// What the Library knows: the Studio Originals, the members' comics newest first, as far as they have been loaded, and
/// the series. A copy is kept on the device, so the next launch, or one with no connection, paints at once.
public struct LibraryCatalog: Codable, Equatable, Sendable {
    public var originals: [LibraryComic]
    public private(set) var members: [LibraryComic]
    public var series: [LibrarySeries]
    /// Where the next page of members' comics starts; nil when there is no more.
    public private(set) var nextOffset: Int?
    /// When the catalog last answered.
    public var refreshedAt: Date?

    public init(originals: [LibraryComic] = [], members: [LibraryComic] = [], series: [LibrarySeries] = [],
                nextOffset: Int? = nil, refreshedAt: Date? = nil) {
        self.originals = originals
        self.members = members
        self.series = series
        self.nextOffset = nextOffset
        self.refreshedAt = refreshedAt
    }

    /// EXPERIENCE § 2.3: coming back to the app reads the catalog again only after ten minutes.
    public static let staleAfter: TimeInterval = 600

    public func isStale(now: Date) -> Bool {
        guard let refreshedAt else { return true }
        let age = now.timeIntervalSince(refreshedAt)
        // A clock set back must not keep an old copy fresh for ever.
        return age >= Self.staleAfter || age < 0
    }

    /// What is read when the connection is back.
    public enum CatchUp: Sendable {
        case nothing, laterPage, everything
    }

    /// EXPERIENCE § 7.3: the connection coming back counts as a return, and a read that failed without it is made good
    /// then, however new the catalog is. A later page that failed is read by itself while the rest is still fresh.
    public func catchUp(hasTrouble: Bool, hasLaterPageTrouble: Bool, now: Date) -> CatchUp {
        if hasTrouble || isStale(now: now) { return .everything }
        return hasLaterPageTrouble ? .laterPage : .nothing
    }

    public var isEmpty: Bool { originals.isEmpty && members.isEmpty }

    /// Every comic once, the Originals first.
    public var comics: [LibraryComic] { Self.unique(originals + members) }

    public func comic(_ id: String) -> LibraryComic? {
        originals.first { $0.id == id } ?? members.first { $0.id == id }
    }

    /// How many of the list's rows are loaded. A refresh behind the person's back reads that far again, so a comic
    /// withdrawn from a later page leaves the Library too.
    public var reach: Int { nextOffset ?? members.count }

    /// The members' comics, read again from the newest.
    public mutating func replaceMembers(_ comics: [LibraryComic], nextOffset next: Int?) {
        members = Self.unique(comics)
        nextOffset = next
    }

    /// A fresh first page when the later ones could not be read again. Where it overlaps the pages already loaded, the
    /// later ones stay after it, so a person far down the Library keeps their place; otherwise it stands alone.
    public mutating func replaceFirstPage(_ page: [LibraryComic], nextOffset next: Int?) {
        let fresh = Self.unique(page)
        let freshIDs = Set(fresh.map(\.id))
        guard next != nil, let last = fresh.last, let overlap = members.lastIndex(where: { $0.id == last.id }),
              overlap + 1 < members.count else { return replaceMembers(page, nextOffset: next) }
        // A comic that left moves every later row up by one. One that was added may already be counted, and a row read
        // twice shows once, while a row passed over would never show.
        let removed = members[...overlap].filter { !freshIDs.contains($0.id) }.count
        members = fresh + members[(overlap + 1)...].filter { !freshIDs.contains($0.id) }
        nextOffset = nextOffset.map { max(0, $0 - removed) }
    }

    public mutating func appendPage(_ page: [LibraryComic], nextOffset next: Int?) {
        members = Self.unique(members + page)
        nextOffset = next
    }

    static func unique(_ comics: [LibraryComic]) -> [LibraryComic] {
        var seen = Set<String>()
        return comics.filter { seen.insert($0.id).inserted }
    }

    // MARK: The kept copy

    /// A new shape takes a new number; a copy with another number is not read.
    static let keptVersion = 1
    /// The kept copy holds the first page only: later pages are read again when the person asks for them.
    static let keptMembers = 48
    static let maxKeptBytes = 2_000_000

    private struct Kept: Codable {
        var version: Int
        var catalog: LibraryCatalog
    }

    /// The bytes to keep on the device; nil when there is nothing worth keeping.
    public func keptCopy() -> Data? {
        guard !isEmpty else { return nil }
        var copy = self
        if copy.members.count > Self.keptMembers {
            copy.members = Array(copy.members.prefix(Self.keptMembers))
            copy.nextOffset = Self.keptMembers
        }
        return try? JSONEncoder().encode(Kept(version: Self.keptVersion, catalog: copy))
    }

    /// The catalog from kept bytes, checked again: a comic the catalog would refuse is left out, and anything
    /// unreadable is nil.
    public init?(kept data: Data) {
        guard !data.isEmpty, data.count <= Self.maxKeptBytes,
              let kept = try? JSONDecoder().decode(Kept.self, from: data), kept.version == Self.keptVersion
        else { return nil }
        self = kept.catalog
        originals = StudioOriginals.inOrder(
            Self.unique(originals.filter { $0.isListable && !StudioOriginals.held.contains($0.id) })
        )
        members = Self.unique(members.filter { $0.isListable && !StudioOriginals.held.contains($0.id) })
        if isEmpty { return nil }
    }
}
