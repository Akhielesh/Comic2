import Foundation

/// Where the person left off in the comics they read here, for Continue reading. The reader keeps each comic's page
/// under its own key; this log adds when that page last changed, so the newest comes first, and the comic's card, so
/// one from far down the Library can still be shown. It stays on the device. What the screens read also has the places
/// of the person's account, while they sync them (`with(_:record:)`).
public struct ReadingLog: Codable, Equatable, Sendable {
    public struct Place: Codable, Equatable, Sendable {
        public let comic: String
        /// The page's number as the reader keeps it: 0 is the cover.
        public var page: Int
        public var readAt: Date
        /// The comic's last page, for a place from the account, which knows it.
        public let lastPage: Int?
        /// Whether the reader has shown its end at this place, for one of this device. It is looked up each time
        /// (`with(_:record:)`) and nil for a place from before the reader wrote it down.
        var endReached: Bool?

        public init(comic: String, page: Int, readAt: Date, lastPage: Int? = nil) {
            self.comic = comic
            self.page = page
            self.readAt = readAt
            self.lastPage = lastPage
        }

        /// Whoever saw the published book decides. The catalog's page count, which can be older or newer than the pages
        /// that were read, is only for a place nobody else says anything about.
        func isAtTheEnd(of comic: LibraryComic) -> Bool {
            if let endReached { return endReached }
            if let lastPage { return page >= lastPage }
            return comic.pages.map { page >= $0 } ?? false
        }
    }

    /// A comic on Continue reading.
    public struct Unfinished: Equatable, Sendable {
        public let comic: LibraryComic
        public let page: Int

        /// "Page 4 of 12", or "Page 4" while the page count is not known, or no longer true: the comic has grown.
        public var progress: String {
            guard let pages else { return "Page \(page)" }
            return "Page \(page) of \(pages)"
        }

        public var fraction: Double? {
            pages.map { max(0, Double(page) / Double($0)) }
        }

        private var pages: Int? { comic.pages.flatMap { $0 > page ? $0 : nil } }
    }

    public private(set) var places: [Place]
    public private(set) var cards: [LibraryComic]
    /// The comics taken off Continue reading, and when. Their places stay; one read again after that shows again.
    public private(set) var removed: [String: Date]

    public init(places: [Place] = [], cards: [LibraryComic] = [], removed: [String: Date] = [:]) {
        self.places = places
        self.cards = cards
        self.removed = removed
    }

    /// A log written before comics could be taken off the shelf has none.
    public init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        places = try values.decode([Place].self, forKey: .places)
        cards = try values.decode([LibraryComic].self, forKey: .cards)
        removed = try values.decodeIfPresent([String: Date].self, forKey: .removed) ?? [:]
    }

    /// The reader's key for a comic's page (`ReaderScreen.bookmarkKey`).
    public static let bookmarkPrefix = "ComicStudio.publication.page."
    /// As on the web: at most 24 comics, from the past 30 days.
    public static let shownLimit = 24
    public static let shownFor: TimeInterval = 30 * 24 * 60 * 60
    static let keptCards = 48
    static let keptRemovals = 200

    /// The reader's saved pages among everything `UserDefaults` holds.
    public static func bookmarks(in defaults: [String: Any]) -> [String: Int] {
        var pages: [String: Int] = [:]
        for (key, value) in defaults where key.hasPrefix(bookmarkPrefix) {
            let slug = String(key.dropFirst(bookmarkPrefix.count))
            if LibraryComic.isSlug(slug), let page = value as? Int, (0...500).contains(page) { pages[slug] = page }
        }
        return pages
    }

    /// Takes the reader's saved pages as they are now. A new or changed page was read just now; a comic whose page is
    /// gone (it was taken down) leaves the log.
    public mutating func note(_ bookmarks: [String: Int], now: Date) {
        let known = Dictionary(places.map { ($0.comic, $0) }, uniquingKeysWith: { first, _ in first })
        places = Self.newestFirst(bookmarks.map { slug, page in
            if let place = known[slug], place.page == page { return place }
            return Place(comic: slug, page: page, readAt: now)
        })
    }

    static func newestFirst(_ places: [Place]) -> [Place] {
        places.sorted { ($1.readAt, $0.comic) < ($0.readAt, $1.comic) }
    }

    /// The person looked at `comic`: its card is kept, should they read on, and nothing else changes.
    public mutating func looked(at comic: LibraryComic) {
        cards.removeAll { $0.id == comic.id }
        cards.insert(comic, at: 0)
        if cards.count > Self.keptCards { cards.removeLast(cards.count - Self.keptCards) }
    }

    /// The person opened `comic`: it comes first on Continue reading, even when they stop on the same page.
    public mutating func opened(_ comic: LibraryComic, now: Date) {
        looked(at: comic)
        if let index = places.firstIndex(where: { $0.comic == comic.id }) {
            var place = places.remove(at: index)
            place.readAt = now
            places.insert(place, at: 0)
        }
    }

    /// The person takes a comic off Continue reading. That is kept as long as a new day could bring the comic back as what
    /// its series goes on with (`NextIssue.followedFor`).
    public mutating func remove(_ comic: String, now: Date) {
        removed = removed.filter { now.timeIntervalSince($0.value) < NextIssue.followedFor }
        removed[comic] = now
        guard removed.count > Self.keptRemovals else { return }
        let oldest = removed.sorted { ($0.value, $0.key) < ($1.value, $1.key) }.prefix(removed.count - Self.keptRemovals)
        for entry in oldest { removed[entry.key] = nil }
    }

    /// Undo, or nothing of the comic stays here: it is where it was.
    public mutating func putBack(_ comic: String) {
        removed[comic] = nil
    }

    private func isRemoved(_ place: Place) -> Bool {
        removed[place.comic].map { place.readAt <= $0 } ?? false
    }

    /// The saved page of a comic that was started: past its first page, and not on its last. One that was taken off the
    /// shelf still has it, for its own page.
    public func unfinishedPage(of comic: LibraryComic) -> Int? {
        guard let place = places.first(where: { $0.comic == comic.id }), place.page > 1,
              !place.isAtTheEnd(of: comic) else { return nil }
        return place.page
    }

    /// The last page was on screen, whether or not the End card was.
    public func isAtTheEnd(of comic: LibraryComic) -> Bool {
        places.first { $0.comic == comic.id }?.isAtTheEnd(of: comic) ?? false
    }

    /// Continue reading, the comic read last first. The catalog's card wins over the one kept here. An Original has
    /// only the catalog's: its list is always whole, so one that is not on it was withdrawn.
    public func unfinished(in catalog: LibraryCatalog, now: Date) -> [Unfinished] {
        started(in: catalog, places: places.filter { !isRemoved($0) }, now: now)
    }

    /// The same with those that were taken off the shelf: they are not to come back as the comic the Library opens
    /// with.
    func started(in catalog: LibraryCatalog, now: Date) -> [Unfinished] {
        started(in: catalog, places: places, now: now)
    }

    private func started(in catalog: LibraryCatalog, places: [Place], now: Date) -> [Unfinished] {
        let kept = cards.filter { !$0.isOriginal }
        let listed = Dictionary((catalog.comics + kept).map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return places
            .filter { now.timeIntervalSince($0.readAt) < Self.shownFor }
            .compactMap { place in
                guard let comic = listed[place.comic], comic.isListable, let page = unfinishedPage(of: comic)
                else { return nil }
                return Unfinished(comic: comic, page: page)
            }
            .prefix(Self.shownLimit)
            .map { $0 }
    }

    /// The comics on Continue reading that the loaded pages do not hold, also where one is an older issue of a series or
    /// was published here. The catalog is asked whether they are still listed.
    public func unconfirmed(in catalog: LibraryCatalog, now: Date) -> [String] {
        let loaded = Set((catalog.originals + catalog.members).map(\.id))
        return unfinished(in: catalog, now: now).map(\.comic.id).filter { !loaded.contains($0) }
    }

    /// Takes the catalog's answer about `asked`: the comics still listed get their cards as they are now; the others
    /// were withdrawn, held or unlisted, and leave with their places. Returns those, so the reader's own record goes too.
    public mutating func confirm(_ asked: [String], listed: [LibraryComic]) -> [String] {
        let fresh = Dictionary(listed.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        cards = cards.map { fresh[$0.id] ?? $0 }
        let gone = asked.filter { fresh[$0] == nil }
        cards.removeAll { gone.contains($0.id) }
        places.removeAll { gone.contains($0.comic) }
        for comic in gone { putBack(comic) }
        return gone
    }
}
