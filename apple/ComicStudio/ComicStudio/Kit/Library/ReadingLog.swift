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

        public init(comic: String, page: Int, readAt: Date, lastPage: Int? = nil) {
            self.comic = comic
            self.page = page
            self.readAt = readAt
            self.lastPage = lastPage
        }

        func isAtTheEnd(of comic: LibraryComic) -> Bool {
            if let lastPage, page >= lastPage { return true }
            return comic.pages.map { page >= $0 } ?? false
        }
    }

    /// A comic on Continue reading.
    public struct Unfinished: Equatable, Sendable {
        public let comic: LibraryComic
        public let page: Int

        /// "Page 4 of 12", or "Page 4" while the page count is not known.
        public var progress: String {
            guard let pages = comic.pages else { return "Page \(page)" }
            return "Page \(page) of \(pages)"
        }

        public var fraction: Double? {
            guard let pages = comic.pages, pages > 0 else { return nil }
            return min(1, max(0, Double(page) / Double(pages)))
        }
    }

    public private(set) var places: [Place]
    public private(set) var cards: [LibraryComic]

    public init(places: [Place] = [], cards: [LibraryComic] = []) {
        self.places = places
        self.cards = cards
    }

    /// The reader's key for a comic's page (`ReaderScreen.bookmarkKey`).
    public static let bookmarkPrefix = "ComicStudio.publication.page."
    /// As on the web: at most 24 comics, from the past 30 days.
    public static let shownLimit = 24
    public static let shownFor: TimeInterval = 30 * 24 * 60 * 60
    static let keptCards = 48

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

    /// The person opened `comic`: it comes first on Continue reading, even when they stop on the same page.
    public mutating func opened(_ comic: LibraryComic, now: Date) {
        cards.removeAll { $0.id == comic.id }
        cards.insert(comic, at: 0)
        if cards.count > Self.keptCards { cards.removeLast(cards.count - Self.keptCards) }
        if let index = places.firstIndex(where: { $0.comic == comic.id }) {
            var place = places.remove(at: index)
            place.readAt = now
            places.insert(place, at: 0)
        }
    }

    /// The saved page of a comic that was started: past its first page, and not on its last.
    public func unfinishedPage(of comic: LibraryComic) -> Int? {
        guard let place = places.first(where: { $0.comic == comic.id }), place.page > 1,
              !place.isAtTheEnd(of: comic) else { return nil }
        return place.page
    }

    /// The last page was the one on screen, whether or not the End card was.
    public func isAtTheEnd(of comic: LibraryComic) -> Bool {
        places.first { $0.comic == comic.id }?.isAtTheEnd(of: comic) ?? false
    }

    /// Continue reading, the comic read last first. The catalog's card wins over the one kept here. An Original has
    /// only the catalog's: its list is always whole, so one that is not on it was withdrawn.
    public func unfinished(in catalog: LibraryCatalog, now: Date) -> [Unfinished] {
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

    /// The comics on Continue reading that show only their kept cards, because the loaded pages do not hold them. The
    /// catalog is asked whether they are still listed.
    public func unconfirmed(in catalog: LibraryCatalog, now: Date) -> [String] {
        unfinished(in: catalog, now: now).map(\.comic.id).filter { catalog.comic($0) == nil }
    }

    /// Takes the catalog's answer about `asked`: the comics still listed get their cards as they are now; the others
    /// were withdrawn, held or unlisted, and leave with their places. Returns those, so the reader's own record goes too.
    public mutating func confirm(_ asked: [String], listed: [LibraryComic]) -> [String] {
        let fresh = Dictionary(listed.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        cards = cards.map { fresh[$0.id] ?? $0 }
        let gone = asked.filter { fresh[$0] == nil }
        cards.removeAll { gone.contains($0.id) }
        places.removeAll { gone.contains($0.comic) }
        return gone
    }
}
