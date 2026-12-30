import Foundation
#if canImport(CoreGraphics)
import CoreGraphics
#endif

/// Reading on from panel to panel once a double tap has brought one closer (§ 5.2): which panel that was, and what each
/// further tap at the side shows, through both pages of a spread and on to the next page.
public struct PanelTour: Equatable, Sendable {
    /// A page on the leaf.
    public struct Page: Equatable, Sendable {
        /// Its place in the book's list of pages.
        public var index: Int
        /// In reading order.
        public var panels: [NarrationPlace]
        /// How it lies on the screen; nil for a page whose panels cannot come closer, which is shown whole.
        public var room: PanelGuide.Page?

        public init(index: Int, panels: [NarrationPlace], room: PanelGuide.Page?) {
            self.index = index
            self.panels = panels
            self.room = room
        }

        var showsPanels: Bool { room != nil && !panels.isEmpty }
    }

    /// What one tap shows.
    public struct Stop: Equatable, Sendable {
        /// Its place in the book's list of pages.
        public let page: Int
        /// Its place in the page's list of panels.
        public let panel: Int
        /// False where the whole page shows: it has no panels, or this one is as large there as it can be.
        public let isCloser: Bool

        public init(page: Int, panel: Int, isCloser: Bool) {
            self.page = page
            self.panel = panel
            self.isCloser = isCloser
        }
    }

    public enum Step: Equatable, Sendable {
        case show(Stop)
        /// On to the next leaf, or back to the one before.
        case turn
        /// The book ends here: its page is shown whole, and the tour is over.
        case wholePage
    }

    /// A finger beside a panel still means it, this many points away: the paper between two panels belongs to them.
    static let reach = 24.0

    public let stop: Stop
    /// Which way it came to a page that showed no panels then: a page the app draws has them only once it is drawn.
    private let waitsGoingForward: Bool?

    public init(stop: Stop) {
        self.stop = stop
        waitsGoingForward = nil
    }

    /// After a tap at the side: it has come to `stop`, on `leaf`, going `forward` or back.
    public init(stop: Stop, forward: Bool, on leaf: [Page]) {
        self.stop = stop
        waitsGoingForward = leaf.contains { $0.index == stop.page && $0.showsPanels } ? nil : forward
    }

    /// The panel under a finger at `point` of the artwork, both in points: the smallest that holds it, as an inset lies
    /// on a larger panel, else the nearest. Nil when none is near. A panel that is the page is no closer look.
    public static func panel(at point: CGPoint, of panels: [NarrationPlace], art: CGSize) -> Int? {
        let boxes = panels.indices.compactMap { index -> (index: Int, box: CGRect)? in
            guard !panels[index].isWholePage else { return nil }
            return PanelGuide.box(of: panels[index], on: CGRect(origin: .zero, size: art)).map { (index, $0) }
        }
        let under = boxes.filter { distance(from: point, to: $0.box) == 0 }
            .min { $0.box.width * $0.box.height < $1.box.width * $1.box.height }
        let nearest = under ?? boxes.min { distance(from: point, to: $0.box) < distance(from: point, to: $1.box) }
        return nearest.flatMap { distance(from: point, to: $0.box) <= reach ? $0.index : nil }
    }

    /// Where the tour begins on a leaf it has turned to: at its first panel, or going back at its last.
    public static func arriving(forward: Bool, on leaf: [Page]) -> Stop? {
        let stops = stops(on: leaf)
        return forward ? stops.first : stops.last
    }

    /// What a tap at the side shows. `hasMore`: there is another page that way.
    public func step(forward: Bool, on leaf: [Page], hasMore: Bool) -> Step {
        let stops = Self.stops(on: leaf)
        guard let here = place(in: stops) else { return .turn }
        let next = here + (forward ? 1 : -1)
        if stops.indices.contains(next) { return .show(stops[next]) }
        return hasMore || !stops[here].isCloser ? .turn : .wholePage
    }

    /// The same panel once the screen has another shape, where it may come closer, or not any more. It stays the one the
    /// reader was on, also among several that show as one whole page, so turning the phone back leads back to it. On a
    /// page whose panels are known only now the tour begins as if it had just come to it.
    public func refitted(on leaf: [Page]) -> Stop {
        guard let page = leaf.first(where: { $0.index == stop.page }) else { return stop }
        if let waitsGoingForward, page.showsPanels {
            return Self.arriving(forward: waitsGoingForward, on: [page]) ?? stop
        }
        var isCloser = false
        if let room = page.room, page.panels.indices.contains(stop.panel) {
            isCloser = PanelGuide.comesCloser(page.panels[stop.panel], on: room)
        }
        return Stop(page: stop.page, panel: stop.panel, isCloser: isCloser)
    }

    private func place(in stops: [Stop]) -> Int? {
        stops.lastIndex { ($0.page, $0.panel) <= (stop.page, stop.panel) } ?? stops.indices.first
    }

    /// Every tap changes what is on the screen, so panels in a row that only the whole page shows are one stop.
    private static func stops(on leaf: [Page]) -> [Stop] {
        var stops: [Stop] = []
        for page in leaf {
            var found: [Stop] = []
            if let room = page.room {
                found = page.panels.indices.filter { PanelGuide.box(of: page.panels[$0], on: room.art) != nil }.map {
                    Stop(page: page.index, panel: $0, isCloser: PanelGuide.comesCloser(page.panels[$0], on: room))
                }
            }
            if found.isEmpty { found = [Stop(page: page.index, panel: 0, isCloser: false)] }
            for stop in found where stop.isCloser || stops.last?.isCloser != false { stops.append(stop) }
        }
        return stops
    }

    private static func distance(from point: CGPoint, to box: CGRect) -> Double {
        let across = max(box.minX - point.x, 0, point.x - box.maxX)
        let down = max(box.minY - point.y, 0, point.y - box.maxY)
        return hypot(Double(across), Double(down))
    }
}
