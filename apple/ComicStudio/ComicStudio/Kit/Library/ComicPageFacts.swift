import Foundation

/// What a comic's own page says about it in few words: the line under its title, how far the person is, and the table
/// further down.
public enum ComicPageFacts {
    /// "20 pages · Rated PG · Indian illustrated folktale". It says only what the Library's card already knows, so it
    /// does not change under the person's eyes when the published comic itself has answered.
    public static func line(_ comic: LibraryComic) -> String {
        [comic.facts, comic.style, comic.readsRightToLeft ? "Reads right to left" : nil]
            .compactMap { $0 }.joined(separator: " · ")
    }

    /// Under the title, always there: the creator's name when they show it.
    public static func byline(_ comic: LibraryComic) -> String {
        comic.creator.map { "By " + $0 } ?? "Made in Comic Studio"
    }

    /// What opens the reader, named for where it opens: at the page the person is on, or from the beginning, for the
    /// first time or again.
    public static func readTitle(savedPage: Int?, isRead: Bool) -> String {
        if let savedPage { return "Continue from page \(savedPage)" }
        return isRead ? "Read again" : "Read"
    }

    /// The same where there is little room, in a bar.
    public static func shortReadTitle(savedPage: Int?, isRead: Bool) -> String {
        savedPage == nil ? readTitle(savedPage: nil, isRead: isRead) : "Continue"
    }

    /// The filled button on the page of an issue that was read to its end, and the one in the bar. "Read again" stands
    /// beside it.
    public static func readTitle(issue: Int) -> String { "Read Issue \(issue)" }

    /// Under the progress bar of a comic that was started. The button beside it names the page.
    public static func left(from page: Int, of pages: Int) -> String {
        let left = pages - page
        return left < 1 ? "Last page" : left == 1 ? "1 page left" : "\(left) pages left"
    }

    /// One row of the table.
    public struct Row: Equatable, Identifiable, Sendable {
        public let name: String
        /// Nil while it is still being read: its place is held.
        public let value: String?
        public var id: String { name }

        public init(name: String, value: String?) {
            self.name = name
            self.value = value
        }
    }

    /// The row that leads to the series, for a comic whose series only the published comic itself has named. It comes
    /// with the languages and stands after them, so nothing moves under a finger.
    public static func row(_ place: SeriesPlace) -> Row {
        Row(name: place.isCollection ? "Collection" : "Series", value: place.line)
    }

    /// `languages` is nil while the published comic has not answered, and `isWaiting` false once it will not.
    public static func rows(_ comic: LibraryComic, pages: Int?, languages: [String]?, readsRightToLeft: Bool,
                            isWaiting: Bool) -> [Row] {
        var rows: [Row] = []
        if let pages, pages > 0 { rows.append(Row(name: "Length", value: LibraryComic.pageCount(pages))) }
        rows.append(Row(name: "Rating", value: comic.rating))
        if let style = comic.style { rows.append(Row(name: "Style", value: style)) }
        if readsRightToLeft { rows.append(Row(name: "Reading", value: "Right to left")) }
        // The last one, so nothing under it moves when it comes.
        if let languages {
            if !languages.isEmpty {
                rows.append(Row(name: languages.count == 1 ? "Language" : "Languages",
                                value: languages.joined(separator: ", ")))
            }
        } else if isWaiting {
            rows.append(Row(name: "Language", value: nil))
        }
        return rows
    }
}

/// Which issue of which numbered series a comic is: the line under a cover that stands among other comics.
public struct IssueLine: Equatable, Sendable {
    public let number: Int
    public let series: String

    public init(number: Int, series: String) {
        self.number = number
        self.series = series
    }

    /// "Issue 2 · Moon Pirates". The number comes first: where there is little room, only the name loses its end.
    public var text: String { "Issue \(number) · \(series)" }

    /// "Issue 2 of Moon Pirates".
    public var spoken: String { "Issue \(number) of \(series)" }

    /// By comic, for all of the catalog. A collection's stories have no numbers, and so no line.
    static func all(in catalog: LibraryCatalog) -> [String: IssueLine] {
        var lines: [String: IssueLine] = [:]
        for series in catalog.series where !series.isCollection {
            for issue in series.issues where lines[issue.comic] == nil {
                lines[issue.comic] = IssueLine(number: issue.number, series: series.title)
            }
        }
        return lines
    }
}

/// Which issue of which series a comic is, or whose collection it is in, for the line on its page that leads there.
public struct SeriesPlace: Equatable, Identifiable, Sendable {
    /// The slug of the series' own page.
    public let id: String
    public let title: String
    /// Its stories have no numbers.
    public let isCollection: Bool
    private let number: Int?
    private let count: Int?

    /// An issue of a series, as the published comic names it. `count` is nil when nobody says how many there are.
    public init(series id: String, title: String, number: Int, count: Int?) {
        self.id = id
        self.title = title
        self.number = number
        self.count = count
        isCollection = false
    }

    /// What the Library knows of it: its series before a collection it is in. Nil when it knows of neither.
    public init?(of comic: String, in catalog: LibraryCatalog) {
        let sets = catalog.series.filter { set in set.issues.contains { $0.comic == comic } }
        guard let set = sets.first(where: { !$0.isCollection }) ?? sets.first,
              let issue = set.issues.first(where: { $0.comic == comic }) else { return nil }
        id = set.id
        title = set.title
        isCollection = set.isCollection
        number = set.isCollection ? nil : issue.number
        count = set.isCollection ? nil : set.issues.count
    }

    /// "Issue 2 of 4".
    private var position: String? { number.map { SeriesPlan.position($0, of: count ?? 0) } }

    /// "Issue 2 of 4 · Night Market", or "In the collection Summer Nights".
    public var line: String { position.map { "\($0) · \(title)" } ?? "In the collection \(title)" }

    /// "Issue 2 of 4 in Night Market".
    public var spoken: String { position.map { "\($0) in \(title)" } ?? line }
}
