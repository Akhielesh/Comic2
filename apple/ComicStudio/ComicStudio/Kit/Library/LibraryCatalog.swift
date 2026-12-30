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

/// What the Library knows: the Studio Originals, the members' comics in the order they were begun, the newest first, as
/// far as they have been loaded, and the series with their older issues. A copy is kept on the device, so the next
/// launch, or one with no connection, paints at once.
public struct LibraryCatalog: Codable, Equatable, Sendable {
    public var originals: [LibraryComic]
    public private(set) var members: [LibraryComic]
    public var series: [LibrarySeries]
    /// Where the next page of members' comics starts; nil when there is no more.
    public private(set) var nextOffset: Int?
    /// When the catalog last answered.
    public var refreshedAt: Date?
    /// The issues that `issues` gives. Optional, because a copy an earlier version kept has no such field and must open.
    private var older: [LibraryComic]?
    /// Comics that were published here just now and asked for by their address, because no page holds them. The list is in
    /// the order comics were begun, so one from last year can stand far down it. Optional, as `older` is.
    private var published: [LibraryComic]?
    /// The comics that came with Load more since the list was last read. They are no news, and the kept copy, which has
    /// the first page only, never names any.
    private var later: Set<String>?

    public init(originals: [LibraryComic] = [], members: [LibraryComic] = [], series: [LibrarySeries] = [],
                nextOffset: Int? = nil, refreshedAt: Date? = nil, issues: [LibraryComic] = []) {
        self.originals = originals
        self.members = members
        self.series = series
        self.nextOffset = nextOffset
        self.refreshedAt = refreshedAt
        older = Self.any(issues)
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

    public var isEmpty: Bool { originals.isEmpty && members.isEmpty && published == nil }

    /// Every comic once, the Originals first. The series' older issues are not among them: they are no news, and what
    /// counts comics or lists them by style goes by the list the catalog gives.
    public var comics: [LibraryComic] { Self.unique(originals + community) }

    /// The members' comics as the shelves have them: the list, after what was published here and is not on it yet.
    public var community: [LibraryComic] { published.map { Self.unique($0 + members) } ?? members }

    public func comic(_ id: String) -> LibraryComic? {
        originals.first { $0.id == id } ?? members.first { $0.id == id }
            ?? published?.first { $0.id == id } ?? older?.first { $0.id == id }
    }

    /// Whether the comic came with a later page, so that New comics stays as it is until the list is read again.
    func cameLater(_ id: String) -> Bool { later?.contains(id) ?? false }

    // MARK: What was published here

    /// As many as one look asks for, and as many as are held.
    public static let publishedAtOnce = 10

    /// Whether the lists that were read hold the comic, so that nobody need ask for it.
    public func isListed(_ id: String) -> Bool {
        members.contains { $0.id == id } || originals.contains { $0.id == id }
    }

    /// The catalog answered with `listed` for the new links `asked`. One it does not list is not held.
    public mutating func takePublished(_ listed: [LibraryComic], asked: [String]) {
        let asked = Set(asked)
        keepPublished(listed.filter { asked.contains($0.id) } + (published ?? []).filter { !asked.contains($0.id) })
    }

    /// Nothing says any more that these are still listed: the person has signed out, or, with `id`, the comic is gone.
    public mutating func forgetPublished(_ id: String? = nil) {
        guard let published else { return }
        keepPublished(id == nil ? [] : published.filter { $0.id != id })
    }

    /// Without those the list holds by now.
    private mutating func keepPublished(_ comics: [LibraryComic]) {
        published = Self.any(Array(Self.unique(comics).filter { !isListed($0.id) }.prefix(Self.publishedAtOnce)))
    }

    /// Nil for none, which writes nothing into the kept copy.
    private static func any(_ comics: [LibraryComic]) -> [LibraryComic]? { comics.isEmpty ? nil : comics }

    // MARK: What is gone

    /// The same catalog without these comics.
    mutating func leaveOut(_ ids: Set<String>) {
        func isOut(_ comic: LibraryComic) -> Bool { ids.contains(comic.id) }
        originals.removeAll(where: isOut)
        members.removeAll(where: isOut)
        published = Self.any((published ?? []).filter { !isOut($0) })
        older = Self.any(issues.filter { !isOut($0) })
    }

    /// These comics are not in the server's list any more. Every later row has moved up, so the next page starts earlier.
    public mutating func withdraw(_ ids: Set<String>) {
        guard !ids.isEmpty else { return }
        let loaded = members.count
        leaveOut(ids)
        nextOffset = nextOffset.map { max(0, $0 - (loaded - members.count)) }
    }

    // MARK: The older issues of the series

    /// Issues of the series that are not in the lists above, asked for by their address. They stand on their series'
    /// shelf, on its page and on their own, and nowhere else.
    public var issues: [LibraryComic] { older ?? [] }

    /// How many comics one request asks for.
    public static let askedAtOnce = 48

    /// Which issues to ask for so that the first `count` series, the ones the Library has shelves for, are whole: each
    /// once, in the order of the shelves. Those that were asked for before are among them, as one may have been
    /// withdrawn since.
    public func missingIssues(ofFirst count: Int = LibraryShelves.seriesLimit) -> [String] {
        var seen = Set(originals.map(\.id)).union(members.map(\.id))
        return series.prefix(count).flatMap(\.issues).map(\.comic).filter { seen.insert($0).inserted }
    }

    /// `slugs` as they are asked for, a few requests one after the other.
    public static func requests(for slugs: [String]) -> [[String]] {
        stride(from: 0, to: slugs.count, by: askedAtOnce).map {
            Array(slugs[$0..<min($0 + askedAtOnce, slugs.count)])
        }
    }

    /// The catalog answered with `listed` for `asked`: an issue it does not list any more is gone. Nothing else changes,
    /// except that what no series names any more, or a list above has by now, is not held twice.
    public mutating func takeIssues(_ listed: [LibraryComic], asked: [String]) {
        let asked = Set(asked)
        let listed = listed.filter { asked.contains($0.id) }
        keepIssues(issues.filter { !asked.contains($0.id) } + listed)
        // The answer counts for what was published here too.
        keepPublished((published ?? []).compactMap { held in
            asked.contains(held.id) ? listed.first { $0.id == held.id } : held
        })
    }

    /// Only those of the series that `missingIssues` asks for: nobody would find out that another had been withdrawn.
    private mutating func keepIssues(_ comics: [LibraryComic]) {
        let named = Set(series.prefix(LibraryShelves.seriesLimit).flatMap(\.issues).map(\.comic))
        let inLists = Set((originals + members).map(\.id))
        older = Self.any(Self.unique(comics).filter { named.contains($0.id) && !inLists.contains($0.id) })
    }

    /// How many of the list's rows are loaded. A refresh behind the person's back reads that far again, so a comic
    /// withdrawn from a later page leaves the Library too.
    public var reach: Int { nextOffset ?? members.count }

    /// The members' comics, read again from the newest. An issue that newer comics pushed off the end stays with its
    /// series, until it is asked for by its address.
    public mutating func replaceMembers(_ comics: [LibraryComic], nextOffset next: Int?) {
        let fresh = Self.unique(comics)
        var pushed: ArraySlice<LibraryComic> = []
        // What is missing before the last one was withdrawn. At the end of the list nothing is pushed off.
        if next != nil, let last = fresh.last, let end = members.lastIndex(where: { $0.id == last.id }) {
            pushed = members[(end + 1)...]
        }
        members = fresh
        nextOffset = next
        later = nil
        keepIssues(issues + pushed)
        keepPublished(published ?? [])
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
        notLater(freshIDs)
        keepPublished(published ?? [])
    }

    /// The next page. What it adds is for Community comics; one that was published here stays where it is until the list
    /// is read again.
    public mutating func appendPage(_ page: [LibraryComic], nextOffset next: Int?) {
        let known = Set(community.map(\.id))
        later = (later ?? []).union(page.map(\.id).filter { !known.contains($0) })
        notLater([])
        members = Self.unique(members + page)
        nextOffset = next
    }

    private mutating func notLater(_ ids: Set<String>) {
        guard let left = later?.subtracting(ids) else { return }
        later = left.isEmpty ? nil : left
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
        copy.later = nil
        // A series stays whole without a connection, also with issues from a later page.
        copy.keepIssues(issues + members.dropFirst(Self.keptMembers))
        let data = try? JSONEncoder().encode(Kept(version: Self.keptVersion, catalog: copy))
        guard copy.older != nil, let data, data.count > Self.maxKeptBytes else { return data }
        // Too much to read back: the comics matter more than whole series.
        copy.older = nil
        return try? JSONEncoder().encode(Kept(version: Self.keptVersion, catalog: copy))
    }

    /// The catalog from kept bytes, checked again: a comic the catalog would refuse is left out, and anything
    /// unreadable is nil. A day that is still to come was kept while the clock was wrong.
    public init?(kept data: Data, now: Date = Date()) {
        guard !data.isEmpty, data.count <= Self.maxKeptBytes,
              let kept = try? JSONDecoder().decode(Kept.self, from: data), kept.version == Self.keptVersion
        else { return nil }
        func checked(_ comics: [LibraryComic]) -> [LibraryComic] {
            Self.unique(comics.filter { $0.isListable && !StudioOriginals.held.contains($0.id) }).map { comic in
                var comic = comic
                if let day = comic.cameOut, day > now { comic.cameOut = nil }
                return comic
            }
        }
        self = kept.catalog
        later = nil
        originals = StudioOriginals.inOrder(checked(originals))
        members = checked(members)
        keepIssues(checked(issues))
        keepPublished(checked(published ?? []))
        if isEmpty { return nil }
    }
}
