import Foundation

/// The comic's first pages on its own page, so a person sees how it is drawn before they open it.
public enum LookInside {
    /// How many pages show.
    public static let limit = 4
    /// Fewer than this say too little to stand in a row of their own.
    static let fewest = 2

    /// One page of the published comic, as far as this row needs to know it.
    public struct Page: Hashable, Identifiable, Sendable {
        /// The number `?p=` uses.
        public let number: Int
        public let picture: URL
        /// The letters the app paints over the picture, where it has none of its own.
        public let letters: LetterSource?
        public var id: Int { number }

        /// Nil for a page that has nothing to show here: the cover, which is on the page already, one the studio
        /// withholds, one that only the web's layout draws whole, and one without a picture.
        public init?(number: Int, picture: URL?, letters: LetterSource? = nil, isWithheld: Bool, needsWebRenderer: Bool) {
            guard number > 0, let picture, !isWithheld, !needsWebRenderer else { return nil }
            self.number = number
            self.picture = picture
            self.letters = letters
        }
    }

    /// The first pages in reading order; none when there are too few.
    public static func first(of pages: [Page]) -> [Page] {
        let first = pages.sorted { $0.number < $1.number }.prefix(limit)
        return first.count < fewest ? [] : Array(first)
    }

    /// The pages to show now. Without a connection, and in Low Data Mode, only the ones that are on this device
    /// already.
    public static func shown(_ pages: [Page], on connection: ReadingConnection, isHere: (Page) -> Bool) -> [Page] {
        guard !mayFetch(on: connection) else { return pages }
        let here = pages.filter(isHere)
        return here.count < fewest ? [] : here
    }

    public static func mayFetch(on connection: ReadingConnection) -> Bool {
        connection == .unmetered || connection == .cellular
    }

    /// Whether the row's place is held while the comic is still being read. A comic of a page or two has no row; for
    /// the rest it nearly always comes, and what is under it does not move then.
    public static func holdsPlace(pages: Int?, on connection: ReadingConnection) -> Bool {
        mayFetch(on: connection) && (pages ?? 0) >= 3
    }
}

extension OfflineCopy {
    /// Whether this device has the file at `url`.
    public func holds(_ url: URL) -> Bool {
        OfflineFile.name(of: url).map { files[$0] != nil } ?? false
    }
}
