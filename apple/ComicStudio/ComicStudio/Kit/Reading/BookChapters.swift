import Foundation

/// A book's chapters as its pages lie (§ 5.1). One chapter alone divides nothing, so a book has them from two on.
public struct BookChapters: Equatable, Sendable {
    /// Pages that belong together, in reading order.
    public struct Group: Equatable, Sendable, Identifiable {
        /// Nil for the pages before the first chapter, and for all of a book without chapters.
        public let name: String?
        /// Positions in the book's pages.
        public let pages: Range<Int>

        /// Never a page's own position, which a list of the pages has for its rows.
        public var id: String { "chapter \(pages.lowerBound)" }
    }

    public let groups: [Group]

    /// As long as the web lets a name be.
    static let longestName = 60

    /// `names` has one entry for each page: the name of the chapter that starts there, or nil.
    public init(_ names: [String?]) {
        let names = names.map { name in
            name.map { String($0.split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(Self.longestName)) }
        }
        let starts = names.indices.filter { names[$0]?.isEmpty == false }
        guard starts.count > 1 else {
            groups = names.isEmpty ? [] : [Group(name: nil, pages: names.indices)]
            return
        }
        let before = starts[0] > 0 ? [Group(name: nil, pages: 0..<starts[0])] : []
        groups = before + zip(starts, starts.dropFirst() + [names.count]).map { Group(name: names[$0], pages: $0..<$1) }
    }

    public var isEmpty: Bool { starts.isEmpty }

    /// The pages where a chapter starts.
    public var starts: [Int] { groups.filter { $0.name != nil }.map(\.pages.lowerBound) }

    /// The name of the chapter this page is in; nil before the first one.
    public func name(at page: Int) -> String? {
        groups.first { $0.pages.contains(page) }?.name
    }
}
