import Foundation

/// A vertical comic as one column (§ 5.5): where every page and the End card lie, which page is being read, and how far
/// to scroll for everything that can be asked. All of it is known from the first moment, also for pages nobody has seen
/// yet, so the view only has to build what is near the screen.
///
/// An offset is what a scroll view calls one: how much of the column is above the screen, in points of the screen.
/// `scale` is how much closer the person has come.
public struct ColumnPlan: Equatable, Sendable {
    /// The screen over the column, in points.
    public struct Screen: Equatable, Sendable {
        public let width: Double
        public let height: Double
        /// Where the reading area begins, below the camera. A page that is asked for has its top here.
        public let top: Double
        /// The column's own place across the screen.
        public let left: Double
        public let columnWidth: Double
        /// Pages end on whole pixels, or a hairline of paper would show between them.
        let pixelsPerPoint: Double

        /// `left` and `room` are the part of the width that is clear of the camera.
        public init(width: Double, height: Double, top: Double, left: Double, room: Double, scale: Double) {
            self.width = width
            self.height = height
            self.top = top
            columnWidth = max(1, min(room, PageFit.widest))
            self.left = left + max(0, room - columnWidth) / 2
            pixelsPerPoint = max(1, scale)
        }

        /// The page here is the one being read. It lies in the upper part of the screen, below the top of a page that
        /// has just been asked for.
        public var line: Double { top + room * ColumnPlan.lineShare }
        var room: Double { max(1, height - top) }

        func rounded(_ points: Double) -> Double {
            max(1, (points * pixelsPerPoint).rounded()) / pixelsPerPoint
        }
    }

    /// What is known of a page.
    public struct Page: Equatable, Sendable {
        /// Its picture's width over its height; nil until there is one.
        public var aspect: Double?
        /// How tall the words are that stand in the picture's place; nil where none do.
        public var words: Double?

        public init(aspect: Double? = nil, words: Double? = nil) {
            self.aspect = aspect
            self.words = words
        }
    }

    static let lineShare = 0.25
    /// A page of a vertical comic, as long as nothing is known about any of them.
    static let usualAspect = 9.0 / 16

    public let screen: Screen
    /// The top of every page, and after them the End card's.
    private let tops: [Double]
    /// Where the End card ends.
    public let length: Double

    /// `end` is how tall the End card's words are; it is never shorter than the screen.
    public init(screen: Screen, pages: [Page], end: Double = 0) {
        self.screen = screen
        let others = Self.usual(of: pages)
        // Nothing but the End card needs no room above it: it keeps clear of the camera itself.
        var y = pages.isEmpty ? 0 : screen.top
        var tops: [Double] = []
        for page in pages {
            tops.append(y)
            y += Self.height(of: page, others: others, on: screen)
        }
        self.tops = tops + [y]
        length = y + max(end, screen.height)
    }

    /// The shape of a page that is still unknown: that of the pages in the middle of the others. The cover often has one
    /// of its own.
    private static func usual(of pages: [Page]) -> Double {
        func known(_ pages: some Sequence<Page>) -> [Double] { pages.compactMap(\.aspect).filter { $0 > 0 }.sorted() }
        let inside = known(pages.dropFirst())
        let shapes = inside.isEmpty ? known(pages) : inside
        return shapes.isEmpty ? usualAspect : shapes[shapes.count / 2]
    }

    private static func height(of page: Page, others: Double, on screen: Screen) -> Double {
        let aspect = page.aspect.flatMap { $0 > 0 ? $0 : nil } ?? others
        let picture = screen.columnWidth / aspect
        // Words in the middle of a very long page would be out of sight, so their place is a screen at most.
        return screen.rounded(page.words.map { max($0, min(picture, screen.room)) } ?? picture)
    }

    // MARK: Where things are

    /// How many pages there are. The End card is the row after the last one.
    public var count: Int { tops.count - 1 }

    public func top(of row: Int) -> Double { tops[row] }

    public func height(of row: Int) -> Double { (row < count ? tops[row + 1] : length) - tops[row] }

    /// The page at this height of the column, or `count` for the End card.
    public func row(at y: Double) -> Int {
        // The first top further down comes right after it.
        var low = 0, high = tops.count
        while low < high {
            let middle = (low + high) / 2
            if tops[middle] <= y { low = middle + 1 } else { high = middle }
        }
        return max(0, low - 1)
    }

    /// The page at the reading line. The comic is at its end once the End card fills more than half of the screen that can
    /// be seen: so much of its bottom is `covered` by Read to me's bar or by the transcript's sheet.
    public func position(at offset: Double, covered: Double = 0, scale: Double = 1) -> ReaderPosition {
        let last = max(0, count - 1)
        let seen = max(1, screen.height - covered)
        if offset + seen - tops[count] * scale > seen / 2 {
            return ReaderPosition(page: last, isAtEnd: true)
        }
        return ReaderPosition(page: min(last, row(at: (offset + screen.line) / scale)))
    }

    /// The pages and the End card that show within `screens` of the screen, above it and below it.
    public func rows(at offset: Double, scale: Double = 1, within screens: Double = 0) -> Range<Int> {
        let margin = screens * screen.height
        let first = row(at: (offset - margin) / scale)
        // What only begins at the bottom edge is not in sight.
        let last = row(at: (offset + screen.height + margin) / scale - 0.01)
        return first..<max(first, last) + 1
    }

    /// The pages in sight; none where the End card has the screen to itself.
    public func pages(at offset: Double, scale: Double = 1) -> Range<Int> {
        rows(at: offset, scale: scale).clamped(to: 0..<count)
    }

    // MARK: Where to scroll

    public func furthest(scale: Double = 1) -> Double { max(0, length * scale - screen.height) }

    private func clamped(_ offset: Double, scale: Double = 1) -> Double { min(max(0, offset), furthest(scale: scale)) }

    /// A page that is asked for has its top at the top of the reading area. The End card has the whole screen.
    public func offset(of position: ReaderPosition) -> Double {
        clamped(position.isAtEnd || count == 0 ? tops[count] : tops[min(max(0, position.page), count - 1)] - screen.top)
    }

    /// Where a key or a tap at the side leads, with so much of the screen's bottom `covered` by Read to me's bar: nothing
    /// that was under it is passed over.
    public func offset(after step: ColumnStep, from offset: Double, covered: Double = 0, scale: Double = 1) -> Double {
        clamped(offset + step.share * max(1, screen.room - covered), scale: scale)
    }

    /// Where the column lies at its own size once somebody who had come closer goes back: what was in the middle of the
    /// screen still is.
    public func offset(leaving offset: Double, scale: Double) -> Double {
        clamped((offset + screen.height / 2) / scale - screen.height / 2)
    }

    // MARK: What must not move

    /// How much further to scroll because heights have changed since `old`, so that the words being read stay where they
    /// are. What changed above the reading line counts in full and what changed below it not at all. In the page at the
    /// line itself the edge in sight stays, because the page beyond it may be the one that is read.
    ///
    /// A page that becomes longer had its picture still to come. Where that page has most of the screen and has only just
    /// begun, its top stays, or its beginning would be skipped; not so for somebody who came to it `fromBelow`.
    public func correction(from old: ColumnPlan, at offset: Double, scale: Double = 1, fromBelow: Bool = false) -> Double {
        guard old.count == count, old.screen == screen else { return 0 }
        let row = old.row(at: (offset + screen.line) / scale)
        let above = tops[row] - old.tops[row]
        let growth = height(of: row) - old.height(of: row)
        let top = old.tops[row] * scale
        guard growth != 0, row < count, top < offset else { return above * scale }
        let bottom = top + old.height(of: row) * scale
        let hasJustBegun = bottom > offset + screen.height / 2 && top > offset - screen.height
        guard growth < 0 || fromBelow || !hasJustBegun else { return above * scale }
        let share = bottom <= offset + screen.height ? 1 : (offset + screen.line - top) / (bottom - top)
        return (above + growth * share) * scale
    }

    /// A page, and how far down it the reading area begins. It means the same on a screen of any shape.
    public struct Spot: Equatable, Sendable {
        public let position: ReaderPosition
        /// In parts of the page. Below zero the page begins further down, in parts of the way to the reading line.
        let share: Double

        /// How much of the page has gone off the top, in parts of its height.
        public var above: Double { max(0, share) }
    }

    /// Where the column has come to rest, and the pages that are still partly in sight there.
    public struct Rest: Equatable, Sendable {
        public let spot: Spot
        public let inSight: Range<Int>
    }

    public func rest(at offset: Double, covered: Double = 0, scale: Double = 1) -> Rest {
        Rest(spot: spot(at: offset, covered: covered, scale: scale), inSight: pages(at: offset, scale: scale))
    }

    public func spot(at offset: Double, covered: Double = 0, scale: Double = 1) -> Spot {
        let position = position(at: offset, covered: covered, scale: scale)
        guard !position.isAtEnd else { return Spot(position: position, share: 0) }
        let into = (offset + screen.top) / scale - tops[position.page]
        let part = into < 0 ? (screen.line - screen.top) / scale : height(of: position.page)
        return Spot(position: position, share: max(-1, into / part))
    }

    public func offset(of spot: Spot) -> Double {
        guard !spot.position.isAtEnd, spot.position.page < count else { return offset(of: spot.position) }
        let page = spot.position.page
        let toTheLine = screen.line - screen.top
        let into = spot.share * (spot.share < 0 ? toTheLine : height(of: page))
        // Near the end of a page that has become shorter, the line would already be on the next one.
        let y = tops[page] + min(into, height(of: page) - toTheLine - 1) - screen.top
        // Nor does turning the screen finish a comic.
        return clamped(page == count - 1 ? min(y, tops[count] - screen.height / 2) : y)
    }
}

extension LetterPlace {
    /// The longest side to decode a picture of this shape at. `usual` is enough for a page that is seen whole. In a column
    /// a long page would be a blur at that size, so there it counts how wide it is shown, within the memory a page may
    /// take and in one piece for the graphics chip.
    public func longestSide(aspect: Double, usual: Int) -> Int {
        guard alone?.isColumn == true, aspect > 0 else { return usual }
        let size = pixels(aspect: aspect)
        return max(usual, min(12_000, max(size.width, size.height)))
    }
}

/// How far a key or a tap at the side goes in a column, in parts of the reading area.
public enum ColumnStep: CaseIterable, Sendable {
    /// Most of a screen, so the last lines of the one before stay in sight.
    case screen, screenBack
    case line, lineBack

    var share: Double {
        switch self {
        case .screen: return 0.8
        case .screenBack: return -0.8
        case .line: return 0.25
        case .lineBack: return -0.25
        }
    }
}

/// Tells a column's own reports from what is asked of it. The reader around the column is told of every page the person
/// scrolls to, and says that page back with its next update. Taken for a request, that would pull the page's top under
/// the finger, which is a new report, and so on.
public struct ColumnPlace: Equatable, Sendable {
    /// The page the reader and the column agree on.
    public private(set) var here: ReaderPosition
    /// The person has scrolled back up to it, and so comes to its end first.
    public private(set) var isFromBelow = false
    /// What the reader said last. It says the same again with every other thing that changes.
    private var heard: ReaderPosition

    public init(_ position: ReaderPosition) {
        here = position
        heard = position
    }

    /// The person has scrolled, and this is at the reading line. Whether it is news for the reader.
    public mutating func reached(_ position: ReaderPosition) -> Bool {
        guard !Self.same(position, here) else { return false }
        isFromBelow = here.isAtEnd || position.page < here.page
        here = position
        return true
    }

    /// The reader says where it is. Whether the column has to go there.
    public mutating func hears(_ position: ReaderPosition) -> Bool {
        guard position != heard else { return false }
        heard = position
        guard !Self.same(position, here) else { return false }
        isFromBelow = false
        here = position
        return true
    }

    /// The End card is one place, whichever page the reader came from.
    private static func same(_ one: ReaderPosition, _ other: ReaderPosition) -> Bool {
        one.isAtEnd ? other.isAtEnd : one == other
    }
}
