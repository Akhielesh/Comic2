import Foundation
#if canImport(CoreGraphics)
import CoreGraphics
#endif

/// How a leaf lies under the screen: its scale, 1 being its own size, and the point of it in the screen's top left
/// corner, in points of the leaf at that scale, as a scroll view counts.
public struct LeafFraming: Equatable, Sendable {
    public var scale: Double
    public var x: Double
    public var y: Double

    public static let whole = LeafFraming(scale: 1, x: 0, y: 0)

    public init(scale: Double, x: Double, y: Double) {
        self.scale = scale
        self.x = x
        self.y = y
    }

    /// Too close to tell apart, so moving from one to the other would only be a twitch.
    func isNear(_ other: LeafFraming) -> Bool {
        abs(scale - other.scale) < 0.01 && abs(x - other.x) < 1 && abs(y - other.y) < 1
    }

    /// The framing at `progress`, from 0 to 1, of an eased move. The part of the page that shows grows or shrinks
    /// straight from the one to the other, so nothing that is in sight at both ends leaves the screen on the way.
    public static func between(_ start: LeafFraming, _ end: LeafFraming, at progress: Double) -> LeafFraming {
        guard progress > 0, start.scale > 0, end.scale > 0 else { return start }
        guard progress < 1 else { return end }
        let eased = progress * progress * (3 - 2 * progress)
        // By the same factor in every moment: a steady zoom to the eye.
        let scale = start.scale * pow(end.scale / start.scale, eased)
        let change = 1 / end.scale - 1 / start.scale
        let share = abs(change) < 0.0001 ? eased : (1 / scale - 1 / start.scale) / change
        func corner(_ from: Double, _ to: Double) -> Double {
            let from = from / start.scale, to = to / end.scale
            return (from + (to - from) * share) * scale
        }
        return LeafFraming(scale: scale, x: corner(start.x, end.x), y: corner(start.y, end.y))
    }
}

/// What is being read on a page, as far as its picture says where that is.
public struct ReadingPlace: Equatable, Sendable {
    public var panel: NarrationPlace?
    /// The panel with every balloon of its own that reaches over its edge.
    public var reach: NarrationPlace?
    /// The balloon or caption that is to be in sight.
    public var balloon: NarrationPlace?
    /// About half of the lines have been read, of the panel's or, where the page is one panel, of the page's.
    public var isInSecondHalf: Bool

    public init(panel: NarrationPlace? = nil, reach: NarrationPlace? = nil, balloon: NarrationPlace? = nil,
                isInSecondHalf: Bool = false) {
        self.panel = panel
        self.reach = reach
        self.balloon = balloon
        self.isInSecondHalf = isInSecondHalf
    }
}

extension NarrationPlace {
    /// The smallest place that holds both.
    func joined(_ other: NarrationPlace) -> NarrationPlace {
        let left = min(x, other.x), top = min(y, other.y)
        return NarrationPlace(x: left, y: top, width: max(x + width, other.x + other.width) - left,
                              height: max(y + height, other.y + other.height) - top) ?? self
    }
}

/// Read to me leads the eye (§ 5.9): where the view goes for the line being read. A page shown whole comes closer until
/// the line's panel fills the room between the bars; from balloon to balloon it would never rest. A page longer than the
/// screen scrolls instead (`PanelScroll`), and there every balloon comes into sight.
public enum PanelGuide {
    /// The page being read as it lies on its leaf, in points at its own size.
    public struct Page: Equatable, Sendable {
        /// The artwork on the leaf.
        public var art: CGRect
        public var screen: CGSize
        /// What the bars cover of the screen while they show. The panel keeps clear of them also while they are hidden,
        /// so a tap that brings them back never puts one over it.
        public var above: Double
        public var below: Double
        /// How tall the leaf is; more than the screen when it scrolls.
        public var length: Double
        /// Whether coming closer is any use: not when the page's words are set outside its art.
        public var canZoom: Bool
        /// In a column of pages, how far down the screen the reading line is (`ColumnPlan`); nil on a leaf.
        public var line: Double?

        public init(art: CGRect, screen: CGSize, above: Double, below: Double, length: Double, canZoom: Bool,
                    line: Double? = nil) {
            self.art = art
            self.screen = screen
            self.above = above
            self.below = below
            self.length = length
            self.canZoom = canZoom
            self.line = line
        }

        var isLongerThanTheScreen: Bool { length > Double(screen.height) + 1 }
    }

    /// The panel stands this far from the sides of the screen and from the bars.
    static let margin = 12.0
    /// Less than this is no closer look, only a movement.
    static let smallestZoom = 1.2
    /// A small panel keeps some of the page around it, and the art stays sharp.
    static let largestZoom = 2.5
    /// The lettering is drawn to the size of the page. On a page this wide, as on an iPad, it can be read as it is.
    static let readablePage = 480.0
    /// So can a panel this large, whatever its page.
    static let readablePanel = 320.0
    /// A box narrower than this share of the page's shorter side is a wrong measurement, not a panel. A balloon can be as
    /// small as a word, so this is no rule for it.
    static let sliver = 0.1
    /// The ring round a balloon needs this much around it, and a hair of air.
    static let ring = 8.0

    /// How long the view takes to a panel, and back to the whole page: within the breath before the page turns, with a
    /// little of it left over.
    public static let approach = 0.55
    public static let retreat = 0.35

    public static func duration(to framing: LeafFraming) -> Double {
        framing.scale > 1 ? approach : retreat
    }

    /// Where the view belongs while `panel` is read, or with nil between panels: the whole page. Nil leaves it where it
    /// is, which only a page that scrolls asks for. A box that cannot be a panel is treated as none. A panel the person
    /// asked for comes closer also where the reading would find it large enough.
    public static func framing(for panel: NarrationPlace?, on page: Page, from current: LeafFraming,
                               isAskedFor: Bool = false) -> LeafFraming? {
        framing(for: panel.map { ReadingPlace(panel: $0) }, on: page, from: current, isAskedFor: isAskedFor)
    }

    /// The same for a line, whose balloon may be known.
    public static func framing(for reading: ReadingPlace?, on page: Page, from current: LeafFraming,
                               isAskedFor: Bool = false) -> LeafFraming? {
        if page.isLongerThanTheScreen {
            guard let reading, current.scale < 1.01, let y = scrolled(to: reading, on: page, from: current.y) else { return nil }
            return LeafFraming(scale: 1, x: 0, y: y)
        }
        guard page.canZoom, let panel = reading?.panel, var box = trustedBox(of: panel, on: page),
              isAskedFor || !isReadable(box, on: page) else { return .whole }
        // The ring goes round the whole of a balloon, so none of the panel's is cut off.
        if let reach = reading?.reach { box = box.union(frame(of: reach, on: page.art)) }
        let across = (margin, Double(page.screen.width) - margin)
        let down = (page.above + margin, Double(page.screen.height) - page.below - margin)
        guard across.0 < across.1, down.0 < down.1 else { return .whole }
        let scale = min(largestZoom, (across.1 - across.0) / Double(box.width), (down.1 - down.0) / Double(box.height))
        guard scale >= (isAskedFor ? 1.01 : smallestZoom) else { return .whole }
        return LeafFraming(
            scale: scale,
            x: offset(panel: (Double(box.minX), Double(box.maxX)), art: (Double(page.art.minX), Double(page.art.maxX)),
                      room: across, scale: scale),
            y: offset(panel: (Double(box.minY), Double(box.maxY)), art: (Double(page.art.minY), Double(page.art.maxY)),
                      room: down, scale: scale)
        )
    }

    /// How far down a page longer than the screen goes for a line; nil where it is.
    private static func scrolled(to reading: ReadingPlace, on page: Page, from current: Double) -> Double? {
        let screen = Double(page.screen.height), room = screen - page.above - page.below
        guard page.art.height > 0, room > 0 else { return nil }
        let panel = reading.panel.flatMap { trustedBox(of: $0, on: page) }
        var y = current
        if let panel, Double(panel.height) <= room || (reading.balloon == nil && !reading.isInSecondHalf) {
            y = PanelScroll.offset(panel: Double(panel.minY)...Double(panel.maxY), current: y, screen: screen,
                                   above: page.above, below: page.below, page: page.length) ?? y
        } else if reading.balloon == nil, reading.isInSecondHalf, panel != nil || reading.panel?.isWholePage != false {
            // Nothing says where the words are. The rest comes into sight once, for the rest of the lines. A box that is
            // no panel says nothing of the page's.
            let end = Double((panel ?? page.art).maxY)
            y = PanelScroll.reveal(end...end, current: y, screen: screen, above: page.above, below: page.below,
                                   page: page.length) ?? y
        }
        if let balloon = reading.balloon {
            let box = frame(of: balloon, on: page.art).insetBy(dx: 0, dy: -ring)
            y = PanelScroll.reveal(Double(box.minY)...Double(box.maxY), current: y, screen: screen, above: page.above,
                                   below: page.below, page: page.length) ?? y
        }
        guard abs(y - current) >= 1 else { return nil }
        if let line = page.line {
            // The page that is read stays at the reading line, or the next touch would report the one before it.
            y = max(0, min(max(y, Double(page.art.minY) - line), Double(page.art.maxY) - line - 1))
        }
        return abs(y - current) < 1 ? nil : y
    }

    /// Whether a panel somebody asks for shows larger than on the whole page. One as wide as the page does not on a
    /// phone held upright, where it fills the screen from side to side already.
    public static func comesCloser(_ panel: NarrationPlace, on page: Page) -> Bool {
        guard !page.isLongerThanTheScreen,
              let framing = framing(for: panel, on: page, from: .whole, isAskedFor: true) else { return false }
        return framing.scale >= smallestZoom
    }

    /// The panel on the leaf, or nil for a box that is a sliver, or the page itself.
    private static func trustedBox(of panel: NarrationPlace, on page: Page) -> CGRect? {
        panel.isWholePage ? nil : box(of: panel, on: page.art)
    }

    /// Where a panel lies on the artwork, or nil for a sliver, which cannot be one.
    static func box(of panel: NarrationPlace, on art: CGRect) -> CGRect? {
        guard art.width > 0, art.height > 0 else { return nil }
        let box = frame(of: panel, on: art)
        return min(box.width, box.height) < sliver * min(art.width, art.height) ? nil : box
    }

    private static func frame(of place: NarrationPlace, on art: CGRect) -> CGRect {
        CGRect(x: art.minX + art.width * place.x, y: art.minY + art.height * place.y,
               width: art.width * place.width, height: art.height * place.height)
    }

    private static func isReadable(_ box: CGRect, on page: Page) -> Bool {
        Double(min(page.art.width, page.art.height)) >= readablePage || Double(min(box.width, box.height)) >= readablePanel
    }

    /// Puts the panel in the middle of the room, but never pulls the edge of the page into it: a panel in a corner
    /// stays in that corner. A page smaller than the room stands in its middle.
    private static func offset(panel: (Double, Double), art: (Double, Double), room: (Double, Double),
                               scale: Double) -> Double {
        let first = art.0 * scale - room.0, last = art.1 * scale - room.1
        guard first < last else { return (first + last) / 2 }
        let centred = (panel.0 + panel.1) / 2 * scale - (room.0 + room.1) / 2
        return min(max(centred, first), last)
    }
}

/// Who moves a leaf while it is read aloud: the reading, until the person does. A zoom or a scroll by hand takes the
/// leaf over at once, and it stays theirs until the reading is on another page. A panel the person asks for (a double
/// tap, or VoiceOver's Zoom to panel) goes before both.
public struct PanelFollowing: Equatable, Sendable {
    public enum Wish: Equatable, Sendable {
        /// The page is not being read, or the view is to stay still.
        case nothing
        /// It is read, and no panel is: between panels and pages, or paused until Play.
        case wholePage
        case panel(NarrationPlace)
        /// A line, with all that is known of its place.
        case line(ReadingPlace)
        case asked(NarrationPlace)

        var isAsked: Bool {
            if case .asked = self { return true }
            return false
        }
    }

    /// The page being read on this leaf; a spread has two.
    public private(set) var page: String?
    public private(set) var wish = Wish.nothing
    /// The leaf lies where the reading put it, so it can still be turned like one nobody has zoomed.
    public private(set) var isLeading = false
    private var isTheirs = false

    public init() {}

    /// Whether the reading may move the view: not once it was switched off, and with Reduce Motion never a page that is
    /// shown whole. A longer one goes on at once, without gliding, or its words would be out of sight.
    public static func leads(followsPanels: Bool, reducesMotion: Bool, showsWholePage: Bool) -> Bool {
        followsPanels && !(reducesMotion && showsWholePage)
    }

    /// What the reading asks of the view on `page`. A page that is not being read has no say while another one is.
    public mutating func wants(_ wish: Wish, on page: String) {
        if wish == .nothing {
            guard page == self.page else { return }
            self.page = nil
            isTheirs = false
        } else if page != self.page || (wish != self.wish && wish.isAsked) {
            self.page = page
            isTheirs = false
        }
        self.wish = wish
    }

    public mutating func personMoved() {
        isLeading = false
        isTheirs = wish != .nothing
    }

    /// The leaf is out of sight, and back at its own size. When it is read again it is followed again.
    public mutating func left() {
        isLeading = false
        isTheirs = false
    }

    /// Where the leaf should go now from `current`, where it is or is on its way to; nil to leave it.
    public mutating func next(on page: PanelGuide.Page, from current: LeafFraming) -> LeafFraming? {
        var reading: ReadingPlace?
        switch wish {
        case .panel(let place): reading = ReadingPlace(panel: place)
        case .line(let place): reading = place
        case .asked(let place): reading = ReadingPlace(panel: place)
        case .nothing, .wholePage: break
        }
        if reading == nil || isTheirs {
            guard isLeading else { return nil }
            reading = nil
        } else if !wish.isAsked {
            // A leaf that was zoomed before the reading came to it is the person's too.
            guard isLeading || current.scale < 1.01 else { return nil }
        }
        guard let target = PanelGuide.framing(for: reading, on: page, from: current, isAskedFor: wish.isAsked),
              !target.isNear(current) else { return nil }
        isLeading = true
        return target
    }
}
