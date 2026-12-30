import Foundation

/// Which pages a reader shows at once (R56, the web's spread rules). Positions are indices in the page list, not page
/// numbers. The first page (the cover) stands alone, and in some books none or two do; after it, spreads pair positions
/// 1–2, 3–4 and so on, and an unpaired last page stands alone. The selected page stays independent of the spread that
/// contains it, so a spread that closes keeps the page the reader chose. Used by the published reader and the on-device
/// reader.
public struct ComicSpreadPagination: Equatable, Sendable {
    public let current: Int
    public let count: Int
    public let usesSpreads: Bool
    /// How many pages at the front stand alone.
    public let alone: Int

    public init(current: Int, count: Int, usesSpreads: Bool, alone: Int = 1) {
        self.current = current
        self.count = count
        self.usesSpreads = usesSpreads
        self.alone = max(0, alone)
    }

    /// The positions on screen: the current page alone, or the spread that holds it. Empty when `current` is not a
    /// position in the book.
    public var visible: Range<Int> {
        guard (0..<max(0, count)).contains(current) else { return 0..<0 }
        guard usesSpreads, current >= alone else { return current..<(current + 1) }
        let first = alone + ((current - alone) / 2) * 2
        return first..<(first + min(2, count - first))
    }

    /// The first position of the page or spread before the visible one; nil at the start.
    public var previous: Int? {
        let first = visible.lowerBound
        guard first > 0 else { return nil }
        return Self(current: first - 1, count: count, usesSpreads: usesSpreads, alone: alone).visible.lowerBound
    }

    /// The first position after the visible pages; nil at the end.
    public var next: Int? {
        let pages = visible
        return !pages.isEmpty && pages.upperBound < count ? pages.upperBound : nil
    }
}
