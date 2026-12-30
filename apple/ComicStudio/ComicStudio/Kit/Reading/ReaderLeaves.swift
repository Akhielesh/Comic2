import Foundation

/// Where the reader is: a page (its index in the page list) or the End card after the last one. On the End card `page`
/// stays the page read last.
public struct ReaderPosition: Hashable, Sendable {
    public var page: Int
    public var isAtEnd: Bool

    public init(page: Int, isAtEnd: Bool = false) {
        self.page = page
        self.isAtEnd = isAtEnd
    }
}

/// The book as the reader turns through it: one page or one spread per leaf (`ComicSpreadPagination` decides which
/// pages pair), then the End card (§ 5.7).
public struct ReaderLeaves: Equatable, Sendable {
    public enum Leaf: Hashable, Sendable {
        case pages(Range<Int>)
        case end
    }

    public let leaves: [Leaf]

    /// `alone` is how many pages at the front never pair.
    public init(pageCount: Int, usesSpreads: Bool, alone: Int = 1) {
        var leaves: [Leaf] = []
        var position: Int? = pageCount > 0 ? 0 : nil
        while let current = position {
            let pagination = ComicSpreadPagination(current: current, count: pageCount, usesSpreads: usesSpreads, alone: alone)
            leaves.append(.pages(pagination.visible))
            position = pagination.next
        }
        if !leaves.isEmpty { leaves.append(.end) }
        self.leaves = leaves
    }

    public var count: Int { leaves.count }

    /// The leaf that shows `position`, or 0 when no leaf does.
    public func index(of position: ReaderPosition) -> Int {
        if position.isAtEnd { return max(0, leaves.count - 1) }
        return leaves.firstIndex { leaf in
            guard case .pages(let range) = leaf else { return false }
            return range.contains(position.page)
        } ?? 0
    }

    /// The pages on the leaf at `index`; empty for the End card.
    public func pages(at index: Int) -> Range<Int> {
        guard leaves.indices.contains(index), case .pages(let range) = leaves[index] else { return 0..<0 }
        return range
    }

    /// Where the reader is once the leaf at `index` is shown: still on the same page when the leaf holds it, else on
    /// the leaf's first page.
    public func position(at index: Int, from current: ReaderPosition) -> ReaderPosition? {
        guard leaves.indices.contains(index) else { return nil }
        switch leaves[index] {
        case .end:
            return ReaderPosition(page: current.page, isAtEnd: true)
        case .pages(let range):
            return ReaderPosition(page: range.contains(current.page) ? current.page : range.lowerBound)
        }
    }

    /// Where a turn from `current` leads; nil at either end.
    public func turning(forward: Bool, from current: ReaderPosition) -> ReaderPosition? {
        position(at: index(of: current) + (forward ? 1 : -1), from: current)
    }

    /// The next entry of VoiceOver's Pages rotor: every page by itself, also the two of a spread, and after them The
    /// End.
    public func entry(forward: Bool, from current: ReaderPosition) -> ReaderPosition? {
        let last = leaves.indices.reversed().map(pages(at:)).first { !$0.isEmpty }?.last
        guard let last else { return nil }
        if current.isAtEnd { return forward ? nil : ReaderPosition(page: last) }
        if forward && current.page >= last { return ReaderPosition(page: last, isAtEnd: true) }
        let page = current.page + (forward ? 1 : -1)
        return page < 0 ? nil : ReaderPosition(page: min(page, last))
    }
}

/// Whether two facing pages are worth it without a fold (§ 5.5). A spread needs both pages readable, and must not
/// shrink the page much below what it would be alone: a portrait iPad shows one large page, a landscape one shows two.
public enum SpreadReadability {
    static let gutter = 12.0
    static let smallestShare = 0.75

    /// `pageAspect` is a page's width over its height.
    public static func prefersSpread(width: Double, height: Double, pageAspect: Double,
                                     minimumPageWidth: Double) -> Bool {
        guard width > 0, height > 0, pageAspect > 0 else { return false }
        let alone = min(width, height * pageAspect)
        let paired = min((width - gutter) / 2, height * pageAspect)
        return paired >= minimumPageWidth && paired >= alone * smallestShare
    }
}

/// What a comic's kind says about its pages (§ 5.5). A kind the app does not know lies like any comic.
public struct PageManner: Equatable, Sendable {
    /// A vertical comic is read downwards, as one column. With VoiceOver or Switch Control it is turned page by page.
    public let isVertical: Bool
    /// Two pages may face each other. A vertical comic goes on below, and a strip is a row by itself.
    public let pairs: Bool

    /// `kind` is the comic's own word for it.
    public init(kind: String?) {
        isVertical = kind == "webtoon"
        pairs = !isVertical && kind != "strip"
    }
}

/// How a page's artwork meets the reading area.
public enum PageFit: Equatable, Sendable {
    /// The whole page in view.
    case whole
    /// As wide as the area; a longer page scrolls down.
    case width

    /// How wide a page that scrolls gets, in points.
    public static let widest = 700.0
    /// A page of a vertical comic stays whole while that leaves it this much of the width it could have.
    static let smallestShare = 0.75

    /// A long page scrolls: it would be unreadably thin if all of it had to fit.
    public init(pageAspect: Double) {
        self = pageAspect > 0 && pageAspect < 0.42 ? .width : .whole
    }

    /// `width` and `height` are the room the page has. A vertical comic's page scrolls also where the whole of it would
    /// be small, as on an iPad on its side, and stays whole on an iPhone held upright, which it nearly fills.
    public init(pageAspect: Double, manner: PageManner, width: Double, height: Double) {
        self.init(pageAspect: pageAspect)
        guard self == .whole, manner.isVertical, pageAspect > 0, width > 0, height > 0 else { return }
        if min(width, height * pageAspect) < min(width, Self.widest) * Self.smallestShare { self = .width }
    }
}

/// The room of a page that stands alone, and what the comic's kind says about its pages.
public struct PageRoom: Equatable, Sendable {
    public let width, height: Double
    public let manner: PageManner
    /// The pages stand under one another in a column (`ColumnPlan`), where every one is as wide as the others.
    public let isColumn: Bool

    public init(width: Double, height: Double, manner: PageManner, isColumn: Bool = false) {
        self.width = width
        self.height = height
        self.manner = manner
        self.isColumn = isColumn
    }

    public func fit(aspect: Double) -> PageFit {
        isColumn ? .width : PageFit(pageAspect: aspect, manner: manner, width: width, height: height)
    }
}
