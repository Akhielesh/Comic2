import QuartzCore
import SwiftUI
import UIKit

/// A leaf's scroll view, which the page being read finds around itself (`PanelFollowerView`). While only the reading
/// has brought the page closer, a sideways drag is left to the pager and turns the page, as it does on a whole one.
final class ReaderLeafScrollView: UIScrollView {
    private(set) lazy var guide = ReaderLeafGuide(scroll: self)

    override func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        if gestureRecognizer === panGestureRecognizer, guide.isLeading {
            let velocity = panGestureRecognizer.velocity(in: self)
            if abs(velocity.x) > abs(velocity.y) { return false }
        }
        return super.gestureRecognizerShouldBegin(gestureRecognizer)
    }
}

/// Read to me's hand on a leaf (§ 5.9): it eases the scroll view to where `PanelFollowing` says the page belongs. It
/// moves only a leaf at rest, and lets go the moment the person moves the page. The moves are drawn frame by frame,
/// because the scroll view's own animations could not be left halfway without a jump. In a column of pages
/// (`ReaderColumn`) it goes to every place that is asked for, so there are never two hands on it.
@MainActor
final class ReaderLeafGuide: NSObject {
    private struct Move {
        var start: LeafFraming
        var end: LeafFraming
        let duration: Double
        /// By the reader around the pages, and not by the reading.
        var isAskedFor = false
        var began: CFTimeInterval?
    }

    /// What the scroll view zooms: the leaf at its own size.
    weak var content: UIView?
    /// The leaf is back at its own size, where its content may take a new height.
    var onWhole: (() -> Void)?
    /// No turn is moving the leaf.
    var isAtRest = false {
        didSet {
            guard isAtRest != oldValue else { return }
            if isAtRest { moveSoon() } else { stop() }
        }
    }
    var isLeading: Bool { following.isLeading }
    /// In a column of pages, how far down the screen the reading line is (`ColumnPlan`).
    var readingLine: Double?

    private weak var scroll: UIScrollView?
    private weak var follower: PanelFollowerView?
    private var following = PanelFollowing()
    private var move: Move?
    private var link: CADisplayLink?
    private var isDue = false
    /// The scroll view reports these moves like a person's.
    private(set) var isMovingIt = false

    init(scroll: UIScrollView) {
        self.scroll = scroll
        super.init()
    }

    /// What the reading asks of the view has changed, or the size of the page it is on.
    func hear(_ follower: PanelFollowerView) {
        following.wants(follower.wish, on: follower.pageID)
        if following.page == follower.pageID { self.follower = follower }
        moveSoon()
    }

    func personMoved() {
        guard !isMovingIt else { return }
        stop()
        following.personMoved()
    }

    /// The leaf has been turned away, or is laid out anew.
    func left() {
        stop()
        following.left()
        follower?.leafScale = 1
    }

    /// The ring keeps its width on the screen, whoever zoomed.
    func fitRing() {
        follower?.leafScale = max(1, CGFloat((move?.end ?? framing).scale))
    }

    // MARK: Asked for

    /// The view is on its way to a place that was asked for.
    var isCalled: Bool { move?.isAskedFor == true }
    /// How far down it will be then.
    var destination: Double { (move?.end ?? framing).y }

    /// Takes the view up or down to a place somebody asks for, which goes before the reading. From there the reading
    /// leads again.
    func go(to y: Double, isAnimated: Bool) {
        stop()
        var end = framing
        end.y = y
        guard isAnimated else {
            show(end)
            return moveSoon()
        }
        move = Move(start: framing, end: end, duration: PanelGuide.duration(to: .whole), isAskedFor: true)
        run()
    }

    /// All that is on the screen lies further down than it did, and the place it is going to lies at `end`.
    func shift(by points: Double, to end: Double) {
        move?.start.y += points
        move?.end.y = end
    }

    // MARK: Moving

    func moveSoon() {
        guard !isDue else { return }
        isDue = true
        // Once this update is over: the page may still be growing to its size, and nothing scrolls during one.
        DispatchQueue.main.async { [weak self] in
            self?.isDue = false
            self?.moveOn()
        }
    }

    private func moveOn() {
        guard isAtRest, !isCalled, let scroll, scroll.window != nil, !scroll.isDragging, !scroll.isDecelerating,
              !scroll.isZooming else { return }
        if let target = following.next(on: page(in: scroll), from: move?.end ?? framing) {
            if UIAccessibility.isReduceMotionEnabled {
                show(target)
                stop()
            } else {
                move = Move(start: framing, end: target, duration: PanelGuide.duration(to: target))
                run()
            }
        }
        fitRing()
    }

    private func run() {
        guard link == nil else { return }
        let link = CADisplayLink(target: self, selector: #selector(step(_:)))
        // As fluent as the finger's own scrolling, where the screen can. Low Power Mode still lowers it.
        link.preferredFrameRateRange = CAFrameRateRange(minimum: 80, maximum: 120, preferred: 120)
        link.add(to: .main, forMode: .common)
        self.link = link
    }

    private func stop() {
        // It holds on to its target until then.
        link?.invalidate()
        link = nil
        move = nil
    }

    @objc private func step(_ link: CADisplayLink) {
        guard var move else { return stop() }
        // From the first frame, not from when it was asked for: a busy moment in between would show as a jump.
        let began = move.began ?? link.timestamp
        move.began = began
        self.move = move
        let progress = (link.targetTimestamp - began) / move.duration
        show(LeafFraming.between(move.start, move.end, at: progress))
        guard progress >= 1 else { return }
        stop()
        if move.isAskedFor { moveSoon() }
    }

    private var framing: LeafFraming {
        guard let scroll else { return .whole }
        return LeafFraming(scale: Double(scroll.zoomScale), x: Double(scroll.contentOffset.x),
                           y: Double(scroll.contentOffset.y))
    }

    private func show(_ framing: LeafFraming) {
        guard let scroll else { return }
        isMovingIt = true
        if Double(scroll.zoomScale) != framing.scale { scroll.zoomScale = CGFloat(framing.scale) }
        // It may lie a little past the scroll view's own edge, where a panel at the edge of the page keeps its margin.
        scroll.contentOffset = CGPoint(x: framing.x, y: framing.y)
        isMovingIt = false
        if framing == .whole { onWhole?() }
    }

    private func page(in scroll: UIScrollView) -> PanelGuide.Page {
        // Without its artwork, which may be loading again, a page has no panels and is shown whole.
        var art = CGRect.zero
        if let content, let follower, follower.window != nil { art = follower.convert(follower.bounds, to: content) }
        return PanelGuide.Page(art: art, screen: scroll.bounds.size, above: Double(follower?.covered.top ?? 0),
                               below: Double(follower?.covered.bottom ?? 0),
                               length: Double(content?.bounds.height ?? scroll.bounds.height),
                               canZoom: follower?.canZoom ?? false, line: readingLine)
    }
}
