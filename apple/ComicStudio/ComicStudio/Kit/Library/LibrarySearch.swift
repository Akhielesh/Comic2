import Foundation

/// Finds comics among those the app already has. Case, accents and letter width never matter: "cafe" finds "Café".
/// Every word must match somewhere; a title counts most, then the creator, the style, the format and the synopsis.
public enum LibrarySearch {
    static let maxLength = 80

    /// The query as it is searched and kept: one line, single spaces, at most 80 characters.
    public static func tidy(_ query: String) -> String {
        String(query.split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(maxLength))
            .trimmingCharacters(in: .whitespaces)
    }

    public static func fold(_ text: String) -> String {
        text.folding(options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive], locale: nil).lowercased()
    }

    static func words(_ text: String) -> [String] {
        fold(text).split { !$0.isLetter && !$0.isNumber }.map(String.init)
    }

    /// The matching comics, best first; ones that match equally keep the catalog's order.
    public static func results(for query: String, in comics: [LibraryComic]) -> [LibraryComic] {
        let phrase = words(query)
        guard !phrase.isEmpty else { return [] }
        return LibraryCatalog.unique(comics).enumerated()
            .compactMap { index, comic in score(comic, phrase).map { (index, $0, comic) } }
            .sorted { ($1.1, $0.0) < ($0.1, $1.0) }
            .map(\.2)
    }

    /// What title searches have found beyond the loaded pages, after the catalog's `answer` for `title`. A comic it
    /// names is taken as it is now. One whose title holds the words, but which a whole answer leaves out, is no longer
    /// listed.
    public static func found(_ found: [LibraryComic], after answer: [LibraryComic], for title: String, isWhole: Bool,
                             beyond loaded: [LibraryComic]) -> [LibraryComic] {
        let answered = Set(answer.map(\.id))
        let known = Set(loaded.map(\.id))
        let kept = found.filter { comic in
            !answered.contains(comic.id) && !(isWhole && hasTitle(comic, with: title))
        }
        return LibraryCatalog.unique(kept + answer.filter { !known.contains($0.id) })
    }

    /// Whether the catalog names the comic when it is asked for `query`: its title holds the words as they are typed.
    static func hasTitle(_ comic: LibraryComic, with query: String) -> Bool {
        let words = titleWords(query)
        return !words.isEmpty && comic.title.range(of: words, options: [.caseInsensitive, .literal]) != nil
    }

    /// The characters the catalog looks for inside a title. A star is its wildcard, never the person's.
    public static func titleWords(_ query: String) -> String { tidy(query).filter { $0 != "*" } }

    /// Points for one word in one field: a whole word, the start of a word, or inside one. A single letter counts only
    /// at the start of a word, or nearly everything would match.
    private struct Weight {
        let whole, start, inside: Int
    }

    private static let titleWeight = Weight(whole: 100, start: 80, inside: 50)

    private static func points(_ word: String, in field: [String], _ weight: Weight) -> Int {
        var best = 0
        for candidate in field {
            if candidate == word { return weight.whole }
            if candidate.hasPrefix(word) {
                best = max(best, weight.start)
            } else if word.count > 1, weight.inside > best, candidate.contains(word) {
                best = weight.inside
            }
        }
        return best
    }

    static func score(_ comic: LibraryComic, _ query: [String]) -> Int? {
        let title = words(comic.title)
        let creator = words(comic.creator ?? "")
        let style = words(comic.style ?? "")
        let format = words(formatWords(of: comic))
        // One letter alone would match every synopsis that says "a"; beside other words it may.
        let summary = query.count == 1 && query[0].count == 1 ? [] : words(comic.summary)
        var total = 0
        for word in query {
            let best = max(points(word, in: title, titleWeight),
                           points(word, in: creator, Weight(whole: 45, start: 40, inside: 25)),
                           points(word, in: style, Weight(whole: 35, start: 30, inside: 18)),
                           points(word, in: format, Weight(whole: 16, start: 14, inside: 0)),
                           // Inside a synopsis word is chance ("art" in "heart"), not a match.
                           points(word, in: summary, Weight(whole: 10, start: 6, inside: 0)))
            guard best > 0 else { return nil }
            total += best
        }
        return total + phrasePoints(title, query)
    }

    /// More for a title that holds the words side by side, and most for one that is nothing else.
    private static func phrasePoints(_ title: [String], _ query: [String]) -> Int {
        if title == query { return 1_000 }
        let title = title.joined(separator: " ")
        let phrase = query.joined(separator: " ")
        if title.hasPrefix(phrase) { return 500 }
        return title.contains(phrase) ? 200 : 0
    }

    /// The person's own comics whose title holds every word, best first; ones that match equally keep their order.
    public static func titles(for query: String, in comics: [MyComic]) -> [MyComic] {
        titled(query, in: comics, title: \.title)
    }

    /// The same for any kind of comic.
    static func titled<Comic>(_ query: String, in comics: [Comic], title: (Comic) -> String) -> [Comic] {
        let phrase = words(query)
        guard !phrase.isEmpty else { return [] }
        return comics.enumerated()
            .compactMap { index, comic in titleScore(words(title(comic)), phrase).map { (index, $0, comic) } }
            .sorted { ($1.1, $0.0) < ($0.1, $1.0) }
            .map(\.2)
    }

    /// The series and collections whose name holds every word, best first and no more than Search has rows for. They
    /// come from the comics the Library has, so the catalog's answer for a title changes nothing about them. One is left
    /// out while no comic of it that the filter lets through is here, or while it leads nowhere (`LibraryShelves.way`).
    public static func series(for query: String, in catalog: LibraryCatalog, filter: LibraryFilter,
                              way: (LibrarySeries) -> LibraryShelves.SeriesWay?) -> [SeriesFind] {
        var found: [SeriesFind] = []
        for series in titled(query, in: catalog.series, title: \.title) where found.count < SeriesFind.limit {
            let here = series.issues.compactMap { catalog.comic($0.comic) }.filter(filter.includes)
            guard let cover = here.first(where: { $0.cover != nil }) ?? here.first, let way = way(series) else { continue }
            // As many as there are where it leads: its own page lists them all, the grid those that are here.
            found.append(SeriesFind(id: series.id, title: series.title, isCollection: series.isCollection, cover: cover,
                                    count: way == .page ? series.issues.count : here.count))
        }
        return found
    }

    /// The same, or nil while it is not known yet: a kept list without a match is no answer while a newer one is on its
    /// way.
    public static func titles(for query: String, in comics: [MyComic], isReading: Bool) -> [MyComic]? {
        let found = titles(for: query, in: comics)
        return found.isEmpty && isReading ? nil : found
    }

    private static func titleScore(_ title: [String], _ query: [String]) -> Int? {
        var total = 0
        for word in query {
            let best = points(word, in: title, titleWeight)
            guard best > 0 else { return nil }
            total += best
        }
        return total + phrasePoints(title, query)
    }

    public static func noMatch(for words: String) -> String { "No comics match “\(words)”." }

    /// The web's search also finds a book by its shape.
    private static func formatWords(of comic: LibraryComic) -> String {
        [comic.isLandscape ? "Landscape" : "", comic.readsRightToLeft ? "Right to left manga" : "",
         comic.isOriginal ? "Studio Original" : "", comic.pages.map(LibraryComic.pageCount) ?? ""]
            .joined(separator: " ")
    }
}

/// What Search offers before anything is typed: the Studio Originals and the art styles, of the comics the Library's
/// filter lets through. A style the filter leaves nothing of is not there.
public struct SearchStart: Equatable, Sendable {
    /// Nil without an Original to show.
    public let originals: LibraryShelf?
    public let styles: [LibraryShelves.Style]

    public init(_ catalog: LibraryCatalog, filter: LibraryFilter) {
        let originals = catalog.originals.filter(filter.includes)
        self.originals = originals.isEmpty ? nil
            : LibraryShelf(kind: .originals, title: "Studio Originals", items: originals.map { .init(comic: $0) })
        styles = LibraryShelves.styles(in: catalog.comics.filter(filter.includes))
    }

    public var isEmpty: Bool { originals == nil && styles.isEmpty }
}

/// A series or a collection that Search found by its name.
public struct SeriesFind: Equatable, Identifiable, Sendable {
    /// So many stand over the comics at most.
    public static let limit = 3

    /// The slug of its own page.
    public let id: String
    public let title: String
    public let isCollection: Bool
    /// The comic whose cover stands for it: its first one here.
    public let cover: LibraryComic
    public let count: Int

    private var kind: String { isCollection ? "Collection" : "Series" }

    private var parts: String {
        isCollection ? LibraryComic.comicCount(count) : count == 1 ? "1 issue" : "\(count) issues"
    }

    /// "Series · 4 issues", or "Collection · 6 comics".
    public var facts: String { "\(kind) · \(parts)" }

    /// "Moon Pirates, series, 4 issues".
    public var spoken: String { "\(title), \(kind.lowercased()), \(parts)" }
}

/// What Search has for some words: the series of that name and the comics the Library's filter lets through, or why there
/// is nothing to show. What is counted, what is said and what is listed all come from here.
public struct LibraryAnswer: Equatable, Sendable {
    public enum Nothing: Equatable, Sendable {
        /// No comic matches, with the filter or without it.
        case noMatch
        /// So many comics match, and the filter leaves every one of them out.
        case filteredOut(Int)
        /// The same of the comics known so far. The catalog names only the newest titles that match, and this many do,
        /// so there may be others that the filter would let through.
        case filteredOutSoFar
    }

    public let words: String
    public let filter: LibraryFilter
    /// Over the comics, and not counted with them.
    public let series: [SeriesFind]
    /// Best first.
    public let comics: [LibraryComic]
    /// Why there is none; nil while there is something to show.
    public let nothing: Nothing?

    /// `known` are the comics on the device with those the catalog has named, before any filter. `titleLimit` is how many
    /// the catalog names at most for one title.
    public init(words: String, in known: [LibraryComic], series: [SeriesFind] = [], filter: LibraryFilter,
                titleLimit: Int) {
        self.words = words
        self.filter = filter
        self.series = series
        let matches = LibrarySearch.results(for: words, in: known)
        comics = matches.filter(filter.includes)
        if !comics.isEmpty || !series.isEmpty {
            nothing = nil
        } else if matches.isEmpty {
            nothing = .noMatch
        } else if matches.filter({ LibrarySearch.hasTitle($0, with: words) }).count >= titleLimit {
            nothing = .filteredOutSoFar
        } else {
            nothing = .filteredOut(matches.count)
        }
    }

    /// "12 comics", over the list.
    public var count: String { LibraryComic.comicCount(comics.count) }

    /// What VoiceOver says once the typing pauses: "12 comics", "1 series, 3 kids-friendly comics", or why there is
    /// nothing.
    public var spoken: String {
        guard nothing == nil else { return title }
        let collections = series.filter(\.isCollection).count
        return [series.count > collections ? "\(series.count - collections) series" : nil,
                collections == 0 ? nil : collections == 1 ? "1 collection" : "\(collections) collections",
                comics.isEmpty ? nil : spokenCount].compactMap { $0 }.joined(separator: ", ")
    }

    private var spokenCount: String {
        guard filter == .kidsFriendly else { return count }
        return comics.count == 1 ? "1 kids-friendly comic" : "\(comics.count) kids-friendly comics"
    }

    /// In the place of the list, while there is none.
    public var title: String {
        switch nothing {
        case nil: return count
        case .noMatch: return LibrarySearch.noMatch(for: words)
        case .filteredOut: return "No kids-friendly comics match “\(words)”."
        case .filteredOutSoFar: return "No kids-friendly comics among the first matches for “\(words)”."
        }
    }

    /// Under it: what to try, or what there is without the filter.
    public var advice: String {
        switch nothing {
        case nil: return ""
        case .noMatch: return "Try a title, a style, or a word from the story."
        case .filteredOut(1): return "1 other comic does."
        case .filteredOut(let others): return "\(others) other comics do."
        case .filteredOutSoFar: return "Type more of the title to look further."
        }
    }
}

/// What Search has of the person's own comics: before anything is typed their latest ones, then those whose title
/// matches.
public enum OwnComicsAnswer: Equatable, Sendable {
    /// Not known yet: there is no list, or the kept one has no match and a newer one is on its way.
    case unknown
    /// They have not made a comic yet.
    case noComics
    case latest([MyComic])
    case matches([MyComic])
    case noMatch

    /// A few to go on with; the rest are on the My comics tab, or a word away.
    public static let latestLimit = 6

    public init(words: String, in comics: [MyComic]?, isReading: Bool) {
        guard let comics else {
            self = .unknown
            return
        }
        // Before typing the kept list shows as it is, as on the My comics tab, so nothing blinks at each read.
        if words.isEmpty {
            self = comics.isEmpty ? .noComics : .latest(Self.latest(of: comics))
        } else if let found = LibrarySearch.titles(for: words, in: comics, isReading: isReading) {
            self = !found.isEmpty ? .matches(found) : comics.isEmpty ? .noComics : .noMatch
        } else {
            self = .unknown
        }
    }

    /// What needs the person first, then the newest edit; the same order each time for equal dates.
    static func latest(of comics: [MyComic]) -> [MyComic] {
        let ordered = comics.sorted { a, b in
            if a.needsYou != b.needsYou { return a.needsYou }
            if a.updatedAt != b.updatedAt { return a.updatedAt > b.updatedAt }
            return a.id < b.id
        }
        return Array(ordered.prefix(latestLimit))
    }

    /// The comics to list, one list for both, so a card that stays while the person types is the same card.
    public var comics: [MyComic] {
        switch self {
        case .latest(let comics), .matches(let comics): return comics
        case .unknown, .noComics, .noMatch: return []
        }
    }

    /// What VoiceOver says once the typing of `words` pauses; nil while there is nothing to say.
    public func spoken(for words: String) -> String? {
        guard !words.isEmpty else { return nil }
        switch self {
        case .unknown, .latest: return nil
        case .noComics: return MyComicsFilter.all.nothing
        case .matches(let comics): return LibraryComic.comicCount(comics.count)
        case .noMatch: return LibrarySearch.noMatch(for: words)
        }
    }
}

/// The last searches, newest first, kept on the device only.
public struct RecentSearches: Codable, Equatable, Sendable {
    public static let limit = 5
    public private(set) var queries: [String]

    public init(queries: [String] = []) {
        self.queries = []
        for query in queries.reversed() { add(query) }
    }

    /// Puts `query` first. Searching the same words again moves them up instead of listing them twice.
    public mutating func add(_ query: String) {
        let tidy = LibrarySearch.tidy(query)
        guard tidy.count > 1 else { return }
        remove(tidy)
        queries.insert(tidy, at: 0)
        if queries.count > Self.limit { queries.removeLast(queries.count - Self.limit) }
    }

    public mutating func remove(_ query: String) {
        let folded = LibrarySearch.fold(query)
        queries.removeAll { LibrarySearch.fold($0) == folded }
    }

    public mutating func clear() { queries = [] }
}
