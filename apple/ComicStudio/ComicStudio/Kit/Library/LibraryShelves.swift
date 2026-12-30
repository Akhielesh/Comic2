import Foundation

/// One row of covers on the Library.
public struct LibraryShelf: Equatable, Identifiable, Sendable {
    public enum Kind: Codable, Hashable, Sendable {
        /// What is kept on this device, while there is no connection.
        case offline
        case continueReading, originals, new, kidsFriendly, community
        /// A series or a collection, by its slug.
        case series(String)
        /// Comics in one art style.
        case style(String)

        /// A cover here opens the reader, not the comic's page: the person has already chosen to read it, or it is one
        /// of the few they can read now.
        public var opensReader: Bool { self == .continueReading || self == .offline }
    }

    public struct Item: Equatable, Identifiable, Sendable {
        public let comic: LibraryComic
        /// "Page 4 of 12" or "Next: Issue 2" on Continue reading, "Issue 2" on a series, "Issue 2 · Moon Pirates" among
        /// other comics, "6 of 12 pages here" offline.
        public let caption: String?
        /// Which issue of which series it is, where the caption says that.
        public let issue: IssueLine?
        /// How far the person has read, from 0 to 1.
        public let progress: Double?
        /// The issue a series goes on with. The person has not begun it.
        public let isNext: Bool

        public var id: String { comic.id }

        public init(comic: LibraryComic, caption: String? = nil, progress: Double? = nil, isNext: Bool = false) {
            self.comic = comic
            self.caption = caption
            self.progress = progress
            self.isNext = isNext
            issue = nil
        }

        /// A comic among others: its place in its series, or else its own facts.
        init(comic: LibraryComic, issue: IssueLine?) {
            self.comic = comic
            self.issue = issue
            caption = issue?.text
            progress = nil
            isNext = false
        }

        /// What VoiceOver reads after the title. The pages and the rating, which an issue's line leaves no room for, are
        /// still said.
        public var spokenFacts: String {
            issue.map { $0.spoken + ". " + comic.facts } ?? caption ?? comic.facts
        }
    }

    public let kind: Kind
    public let title: String
    public let items: [Item]
    /// A collection has stories where a series has issues.
    public let isCollection: Bool

    public var id: Kind { kind }

    public init(kind: Kind, title: String, items: [Item], isCollection: Bool = false) {
        self.kind = kind
        self.title = title
        self.items = items
        self.isCollection = isCollection
    }

    /// The slug of the series or the collection the shelf shows.
    public var series: String? {
        if case .series(let id) = kind { return id }
        return nil
    }

    /// New comics continues in Community comics below it, and Community comics is already all of them. A series has a
    /// page of its own, however short it is.
    public var offersSeeAll: Bool {
        series != nil || kind != .new && kind != .community && items.count > 3
    }

    /// What the way to a series says, beside its title.
    public var seeAllTitle: String {
        series == nil ? "See all" : "See all \(isCollection ? "stories" : "issues")"
    }

    /// The title and that way are one button there: "Night Market, series, see all issues".
    public var spokenSeeAll: String {
        series == nil ? "See all \(title)"
            : "\(title), \(isCollection ? "collection, see all stories" : "series, see all issues")"
    }

    /// The comics to list one under the other: the first few when See all has the rest, otherwise every one.
    public func rows(atMost count: Int) -> [Item] {
        offersSeeAll ? Array(items.prefix(count)) : items
    }
}

/// Which shelves the Library shows, in order: Kept offline without a connection, Continue reading, Studio Originals,
/// New comics, Kids-friendly, each series, each art style with enough comics, then every other community comic. A
/// shelf that would be empty, or would only repeat the one above it, is not made.
public enum LibraryShelves {
    /// Also for its page while the copies are still to be read.
    public static let offlineTitle = "Kept offline"
    static let newCount = 10
    static let kidsMinimum = 4
    static let styleMinimum = 3
    static let styleLimit = 4
    static let seriesMinimum = 2
    public static let seriesLimit = 6
    static let relatedLimit = 10

    /// The comic the Library opens with: another Studio Original each `day`, never one the person is in the middle of,
    /// whether Continue reading shows it or they took it off, and one they have finished only when they have finished
    /// them all. Nil while they are reading every one.
    /// `current` stays when it still may, so that starting another comic does not change it. Without an Original it is
    /// the newest comic that has a cover.
    public static func featured(in catalog: LibraryCatalog, reading: ReadingLog, finished: Set<String>,
                                filter: LibraryFilter, day: Int, keeping current: String? = nil,
                                now: Date) -> LibraryComic? {
        let started = Set(reading.started(in: catalog, now: now).map(\.comic.id))
        let originals = catalog.originals.filter(filter.includes)
        guard !originals.isEmpty else {
            return catalog.members.first { filter.includes($0) && $0.cover != nil && !started.contains($0.id) }
        }
        let open = originals.filter { !started.contains($0.id) }
        let unread = open.filter { !finished.contains($0.id) && !reading.isAtTheEnd(of: $0) }
        let choice = unread.isEmpty ? open : unread
        guard !choice.isEmpty else { return nil }
        if let current, let comic = choice.first(where: { $0.id == current }) { return comic }
        // A clock set back gives a day before the first.
        return choice[(day % choice.count + choice.count) % choice.count]
    }

    /// `featured` is the comic above the shelves, which is not on them again. `offline` are the copies to begin with
    /// while there is no connection (`OfflineShelf.readable`). `finishedAt` says when each comic was read to its end
    /// (`NextIssue.finishes`).
    public static func home(_ catalog: LibraryCatalog, reading: ReadingLog, finishedAt: [String: Date] = [:],
                            featured: String?, filter: LibraryFilter, offline: [OfflineCopy] = [],
                            now: Date) -> [LibraryShelf] {
        var shelves: [LibraryShelf] = []
        func add(_ shelf: LibraryShelf?, atLeast minimum: Int = 1) {
            if let shelf, shelf.items.count >= minimum { shelves.append(shelf) }
        }

        add(shelf(.offline, in: catalog, reading: reading, filter: filter, offline: offline, now: now))
        if let going = shelf(.continueReading, in: catalog, reading: reading, finishedAt: finishedAt, filter: filter,
                             now: now) {
            add(LibraryShelf(kind: .continueReading, title: going.title,
                             items: going.items.filter { !$0.isNext || $0.id != featured }))
        }
        if let originals = shelf(.originals, in: catalog, reading: reading, filter: filter, now: now) {
            add(LibraryShelf(kind: .originals, title: originals.title,
                             items: originals.items.filter { $0.id != featured }))
        }
        let members = catalog.community.filter { filter.includes($0) && $0.id != featured }
        let new = newest(of: members, in: catalog)
        let lines = IssueLine.all(in: catalog)
        func items(_ comics: some Sequence<LibraryComic>) -> [LibraryShelf.Item] {
            comics.map { .init(comic: $0, issue: lines[$0.id]) }
        }
        add(LibraryShelf(kind: .new, title: "New comics", items: items(new)))
        let kids = members.filter(\.isKidsFriendly)
        // While the filter is on, every shelf is this one.
        if filter == .all, kids.count >= kidsMinimum, kids.count < members.count {
            add(LibraryShelf(kind: .kidsFriendly, title: LibraryFilter.kidsFriendly.title, items: items(kids)))
        }
        for series in catalog.series.prefix(seriesLimit) {
            add(shelf(.series(series.id), in: catalog, reading: reading, filter: filter, now: now),
                atLeast: seriesMinimum)
        }
        for style in styles(in: members).prefix(styleLimit) where style.comics.count < members.count {
            add(LibraryShelf(kind: .style(style.name), title: style.name, items: items(style.comics)),
                atLeast: styleMinimum)
        }
        let isNew = Set(new.map(\.id))
        add(LibraryShelf(kind: .community, title: "Community comics", items: items(members.filter { !isNew.contains($0.id) })))
        return shelves
    }

    /// New comics: the ones that came out last, among those the last read of the list brought. A later page adds to
    /// Community comics only, so nothing moves here while the person reads on. Comics whose day the catalog does not say
    /// come after the others, in its own order.
    private static func newest(of comics: [LibraryComic], in catalog: LibraryCatalog) -> [LibraryComic] {
        let read = comics.filter { !catalog.cameLater($0.id) }
        let dated = read.enumerated()
            .compactMap { index, comic in comic.cameOut.map { (comic: comic, day: $0, index: index) } }
            .sorted { ($1.day, $0.index) < ($0.day, $1.index) }
            .map(\.comic)
        return Array((dated + read.filter { $0.cameOut == nil }).prefix(newCount))
    }

    /// Comics among others, on a shelf or in a list of what was found: an issue of a numbered series says so in the
    /// place of its other facts.
    public static func items(_ comics: [LibraryComic], in catalog: LibraryCatalog) -> [LibraryShelf.Item] {
        let lines = IssueLine.all(in: catalog)
        return comics.map { .init(comic: $0, issue: lines[$0.id]) }
    }

    /// The comics the person is in the middle of, the one read last first, and among them, by the day each could first be
    /// read on with, what their series go on with.
    private static func goingOn(in catalog: LibraryCatalog, reading: ReadingLog, finishedAt: [String: Date],
                                filter: LibraryFilter, now: Date) -> [LibraryShelf.Item] {
        let readAt = Dictionary(reading.places.map { ($0.comic, $0.readAt) }, uniquingKeysWith: { first, _ in first })
        var items = reading.unfinished(in: catalog, now: now).map { begun in
            (date: readAt[begun.comic.id] ?? .distantPast,
             item: LibraryShelf.Item(comic: begun.comic, caption: begun.progress, progress: begun.fraction))
        }
        for offer in NextIssue.offers(in: catalog, reading: reading, finishedAt: finishedAt, filter: filter, now: now) {
            let place = items.firstIndex { $0.date < offer.date } ?? items.endIndex
            items.insert((offer.date, .init(comic: offer.story.comic, caption: offer.story.label, isNext: true)),
                         at: place)
        }
        return items.prefix(ReadingLog.shownLimit).map(\.item)
    }

    /// The shelves a wide window's sidebar lists under the tabs: the Library's own, in its order. New and Community
    /// comics are left out, as they have no page of their own, and so is what is only there without a connection.
    public static func sidebar(_ catalog: LibraryCatalog, reading: ReadingLog, finishedAt: [String: Date] = [:],
                               featured: String?, filter: LibraryFilter, now: Date) -> [LibraryShelf] {
        home(catalog, reading: reading, finishedAt: finishedAt, featured: featured, filter: filter, now: now)
            .filter { $0.kind != .new && $0.kind != .community }
    }

    /// Everything on one shelf, for See all. Nil when the catalog no longer has it.
    public static func shelf(_ kind: LibraryShelf.Kind, in catalog: LibraryCatalog, reading: ReadingLog,
                             finishedAt: [String: Date] = [:], filter: LibraryFilter, offline: [OfflineCopy] = [],
                             now: Date) -> LibraryShelf? {
        let title: String
        let items: [LibraryShelf.Item]
        var isCollection = false
        switch kind {
        case .offline:
            title = offlineTitle
            items = offline.compactMap { copy in
                let known = catalog.comic(copy.slug) ?? reading.cards.first { $0.id == copy.slug }
                return (known ?? copy.card).map { .init(comic: $0, caption: OfflineWords.pagesHere(copy)) }
            }
        case .continueReading:
            title = "Continue reading"
            items = goingOn(in: catalog, reading: reading, finishedAt: finishedAt, filter: filter, now: now)
        case .originals:
            title = "Studio Originals"
            items = catalog.originals.map { .init(comic: $0) }
        case .new, .community:
            title = kind == .new ? "New comics" : "Community comics"
            items = Self.items(catalog.community, in: catalog)
        case .kidsFriendly:
            title = LibraryFilter.kidsFriendly.title
            items = Self.items(catalog.community.filter(\.isKidsFriendly), in: catalog)
        case .series(let id):
            guard let series = catalog.series.first(where: { $0.id == id }) else { return nil }
            title = series.title
            isCollection = series.isCollection
            items = series.issues.compactMap { issue in
                guard let comic = catalog.comic(issue.comic) else { return nil }
                return .init(comic: comic, caption: series.isCollection ? nil : "Issue \(issue.number)")
            }
        case .style(let name):
            title = name
            let style = styles(in: catalog.comics).first { LibrarySearch.fold($0.name) == LibrarySearch.fold(name) }
            items = Self.items(style?.comics ?? [], in: catalog)
        }
        let shown = items.filter { filter.includes($0.comic) }
        return shown.isEmpty ? nil : LibraryShelf(kind: kind, title: title, items: shown, isCollection: isCollection)
    }

    /// Where a tap on a series leads.
    public enum SeriesWay: Equatable, Sendable {
        /// Its own page, with every issue and what is still to come.
        case page
        /// The issues the Library has, in even columns.
        case grid
    }

    /// The series' page while it can be read, otherwise the Library's grid; nil when that would be empty too. The page
    /// lists every issue whatever the Library's filter says, so with the filter on it opens only when each issue is
    /// known here and the filter shows it. `listed` are the issues of a page that is still in memory: it opens without
    /// a connection, and what it lists counts as well.
    public static func way(toSeries id: String, in catalog: LibraryCatalog, filter: LibraryFilter, isOffline: Bool,
                           listed: [SetIssue]?) -> SeriesWay? {
        let series = catalog.series.first { $0.id == id }
        let issues = series?.issues.map { catalog.comic($0.comic) } ?? []
        let suits = filter == .all || (series != nil || listed != nil)
            && issues.allSatisfy { $0.map(filter.includes) ?? false }
            && (listed ?? []).allSatisfy { $0.comic.map(filter.includes) ?? false }
        if suits, !isOffline || listed != nil { return .page }
        return issues.contains { $0.map(filter.includes) ?? false } ? .grid : nil
    }

    public struct Style: Equatable, Identifiable, Sendable {
        public let name: String
        public let comics: [LibraryComic]
        public var id: String { name }

        /// The comic whose cover stands for the style. The catalog lists members' comics newest first, after the
        /// Originals, which have been there all along.
        public var newest: LibraryComic? { comics.first { !$0.isOriginal && $0.cover != nil } ?? comics.first }
    }

    /// The art styles in the catalog, the one with the most comics first. Two spellings that differ only in case or
    /// accents are one style, under the first spelling.
    public static func styles(in comics: [LibraryComic]) -> [Style] {
        var order: [String] = []
        var groups: [String: (name: String, comics: [LibraryComic])] = [:]
        for comic in comics {
            guard let name = comic.style, !name.isEmpty else { continue }
            let key = LibrarySearch.fold(name)
            if groups[key] == nil { order.append(key) }
            groups[key, default: (name, [])].comics.append(comic)
        }
        return order.enumerated()
            .compactMap { index, key in groups[key].map { (index, Style(name: $0.name, comics: $0.comics)) } }
            .sorted { ($1.1.comics.count, $0.0) < ($0.1.comics.count, $1.0) }
            .map(\.1)
    }

    /// "More like this" on a comic's page: its series, then its style, then the other Originals or community comics.
    /// Opened from a filtered Library, it offers only what the filter shows.
    public static func related(to comic: LibraryComic, in catalog: LibraryCatalog,
                               filter: LibraryFilter) -> LibraryShelf? {
        let series = catalog.series.filter { $0.issues.contains { $0.comic == comic.id } }
            .flatMap(\.issues).compactMap { catalog.comic($0.comic) }
        let style = comic.style.map(LibrarySearch.fold)
        let sameStyle = catalog.comics.filter { $0.style.map(LibrarySearch.fold) == style && style != nil }
        let sameKind = comic.isOriginal ? catalog.originals : catalog.community
        let found = LibraryCatalog.unique(series + sameStyle + sameKind)
            .filter { $0.id != comic.id && filter.includes($0) }
        guard !found.isEmpty else { return nil }
        return LibraryShelf(kind: comic.isOriginal ? .originals : .community, title: "More like this",
                            items: items(Array(found.prefix(relatedLimit)), in: catalog))
    }
}
