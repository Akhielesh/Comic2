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
        let words = titleWords(title)
        let answered = Set(answer.map(\.id))
        let known = Set(loaded.map(\.id))
        let kept = found.filter { comic in
            !answered.contains(comic.id)
                && !(isWhole && !words.isEmpty
                     && comic.title.range(of: words, options: [.caseInsensitive, .literal]) != nil)
        }
        return LibraryCatalog.unique(kept + answer.filter { !known.contains($0.id) })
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

    /// The web's search also finds a book by its shape.
    private static func formatWords(of comic: LibraryComic) -> String {
        [comic.isLandscape ? "Landscape" : "", comic.readsRightToLeft ? "Right to left manga" : "",
         comic.isOriginal ? "Studio Original" : "", comic.pages.map(LibraryComic.pageCount) ?? ""]
            .joined(separator: " ")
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
