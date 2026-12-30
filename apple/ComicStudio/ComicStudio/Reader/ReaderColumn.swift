import SwiftUI
import UIKit

/// The keys and the pages reach the column through this.
@MainActor
final class ReaderColumnHand {
    fileprivate weak var controller: ReaderColumnController?

    func step(_ step: ColumnStep) { controller?.step(step) }

    /// Where the column is, or is on its way to; nil before it is laid out.
    var place: ColumnPlan.Spot? { controller?.spotNow }
}

/// A vertical comic as one column that scrolls: its pages under one another and the End card after them. `ColumnPlan`
/// decides where everything lies and which page is being read. The SwiftUI side owns the position, as with `ReaderPager`:
/// the column reports every page the person scrolls to and goes to every page that is asked for, and `ColumnPlace` tells
/// the two apart.
struct ReaderColumn: UIViewControllerRepresentable {
    /// The pages by name, in reading order.
    let pages: [String]
    /// Their pictures' widths over their heights, as far as they are known.
    let shapes: [Double?]
    let position: ReaderPosition
    /// How far down `position` the person was when they left it, where they are going back to it; its top otherwise.
    let spot: ColumnPlan.Spot?
    let screen: ColumnPlan.Screen
    /// What Read to me's bar or the transcript's sheet covers of it at the bottom.
    let covered: Double
    let colorScheme: ColorScheme
    let paper: UIColor
    let hand: ReaderColumnHand
    /// The bars show, and scrolling by hand puts them away.
    let hidesBars: Bool
    /// A page in its place, which says how tall the words are that stand there instead of its picture.
    let page: (Int, @escaping (CGFloat?) -> Void) -> AnyView
    let end: () -> AnyView
    /// Whether a page holds buttons, which then gets every tap on it.
    let hasControls: (Int) -> Bool
    /// The person has gone to another page, and how. What the reading or the reader around the column asked for is not
    /// said back.
    let onPage: (ReaderPosition, ReaderTurnSource) -> Void
    /// The column lies still again, and whether the person has moved it since it did last.
    let onRest: (ColumnPlan.Rest, _ isByHand: Bool) -> Void
    /// Other pages are in sight.
    let onSight: (Range<Int>) -> Void
    let onScroll: () -> Void
    let onMiddleTap: () -> Void
    let onDoubleTap: () -> Void
    /// Asked before a first tap at the side does anything: the way back to this place, for when that tap turns out to be
    /// half of a double tap.
    let wayBack: (ReaderPosition) -> () -> Void
    let onZoomChange: (Bool) -> Void

    func makeUIViewController(context: Context) -> ReaderColumnController {
        ReaderColumnController(column: self, environment: context.environment)
    }

    func updateUIViewController(_ controller: ReaderColumnController, context: Context) {
        controller.update(self, environment: context.environment)
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiViewController: ReaderColumnController,
                      context: Context) -> CGSize? {
        proposal.replacingUnspecifiedDimensions()
    }
}

/// One scroll view with one tall view in it, which pinching zooms as a whole. Only the pages near the screen are built;
/// the others are a height in the plan. When a height changes, everything moves in the same moment, the scroll view's
/// place too, so the words being read stay where they are, also while the column is still coasting.
@MainActor
final class ReaderColumnController: UIViewController, UIScrollViewDelegate, UIGestureRecognizerDelegate {
    /// A page that was asked for, and how far down it.
    private struct Goal {
        let position: ReaderPosition
        let spot: ColumnPlan.Spot?

        func offset(in plan: ColumnPlan) -> Double { spot.map { plan.offset(of: $0) } ?? plan.offset(of: position) }
    }

    /// The first of what may be two taps at the side.
    private struct SideTap {
        let point: CGPoint
        /// Where the column was before it, and how the reader is there again.
        var offset: CGFloat
        let position: ReaderPosition
        let goBack: () -> Void
    }

    private static let doubleTapScale: CGFloat = 2.2
    /// Further than this many screens the column does not slide past everything: the new place fades in.
    private static let longestSlide: CGFloat = 2.5

    private var column: ReaderColumn
    private var environmentValues: EnvironmentValues
    private var place: ColumnPlace
    private var plan: ColumnPlan?
    /// What was covered of it at the bottom when it was last laid out.
    private var covered = 0.0
    /// The pages near the screen, and the End card under the number after the last one.
    private var rows: [Int: UIHostingController<AnyView>] = [:]
    /// The shapes of the pages. In another edition a page keeps the one it had until its new picture is there.
    private var shapes: [Int: Double] = [:]
    /// How tall the words are that stand in a page's place. A page keeps that also while it is away.
    private var words: [Int: Double] = [:]
    private var endHeight = 0.0

    private let scroll = ReaderLeafScrollView()
    /// All of the column. The scroll view zooms it.
    private let content = UIView()
    /// Where the column is. The scroll view's own value can change while its frame does.
    private var offset = CGPoint.zero
    /// The column is being laid out, so what the scroll view reports is nobody's scrolling.
    private var isArranging = false
    private var isZoomed = false
    /// A double tap is taking the column closer or back.
    private var isTapZooming = false
    /// The page that was asked for last. It counts for as long as the column is on its way there.
    private var called: Goal?
    private var goal: Goal? { guide.isCalled ? called : nil }
    /// A page was asked for under a finger that holds the column. It goes there when the finger lets go.
    private var isHeld = false
    /// The bars have been asked to go, and still show.
    private var hasSaidScrolling = false
    private var inSight: Range<Int>?
    private var isSightDue = false
    private var isRestDue = false
    /// The person has moved the column since it lay still last.
    private var isMovedByHand = false
    private weak var leaving: UIView?

    private var sideTaps = EdgeTaps()
    private var sideTap: SideTap?
    /// The touch the side was given last.
    private var sideTouch: EdgeTaps.Tap?
    private let edgeTap = UITapGestureRecognizer()
    private let middleTap = UITapGestureRecognizer()
    private let doubleTap = UITapGestureRecognizer()

    private var guide: ReaderLeafGuide { scroll.guide }
    private var scale: Double { Double(scroll.zoomScale) }
    private var y: Double { Double(offset.y) }
    /// A finger moves the column. While it is coasting nobody holds it any more.
    private var isInHand: Bool { scroll.isDragging && !scroll.isDecelerating }

    init(column: ReaderColumn, environment: EnvironmentValues) {
        self.column = column
        environmentValues = environment
        place = ColumnPlace(column.position)
        super.init(nibName: nil, bundle: nil)
        column.hand.controller = self
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not used")
    }

    override func loadView() {
        let surface = ReaderColumnSurface()
        surface.clipsToBounds = true
        surface.keepsTouch = { [weak self] point, time in self?.keepsTouch(at: point, time: time) ?? false }
        view = surface
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        scroll.delegate = self
        scroll.minimumZoomScale = 1
        scroll.maximumZoomScale = 4
        scroll.bouncesZoom = false
        scroll.showsHorizontalScrollIndicator = false
        scroll.showsVerticalScrollIndicator = false
        scroll.contentInsetAdjustmentBehavior = .never
        // The reader's own keys scroll it (`ReaderKeyboard`), so no key does two things.
        scroll.allowsKeyboardScrolling = false
        scroll.backgroundColor = .clear
        view.addSubview(scroll)
        scroll.addSubview(content)
        guide.content = content
        guide.isAtRest = true

        edgeTap.addTarget(self, action: #selector(tappedEdge(_:)))
        middleTap.addTarget(self, action: #selector(tappedMiddle(_:)))
        doubleTap.addTarget(self, action: #selector(doubleTapped(_:)))
        doubleTap.numberOfTapsRequired = 2
        // Only the middle waits to see whether a second tap follows.
        middleTap.require(toFail: doubleTap)
        for recognizer in [edgeTap, middleTap, doubleTap] {
            recognizer.delegate = self
            view.addGestureRecognizer(recognizer)
        }
        applyAppearance()
        arrange()
    }

    // MARK: Updates from SwiftUI

    func update(_ new: ReaderColumn, environment: EnvironmentValues) {
        let old = column
        column = new
        environmentValues = environment
        new.hand.controller = self
        if !new.hidesBars { hasSaidScrolling = false }
        let isAskedFor = place.hears(new.position)
        guard isViewLoaded else { return }
        applyAppearance()
        if old.pages != new.pages { forget() }
        for (row, host) in rows { fill(host, with: row) }
        arrange()
        if isAskedFor { goToPlace() }
    }

    private func applyAppearance() {
        // The room can differ from the system's appearance; the hosted pages follow this controller.
        overrideUserInterfaceStyle = column.colorScheme == .dark ? .dark : .light
        view.backgroundColor = column.paper
    }

    /// The edition has other pages: the column begins anew, at the page the reader is on.
    private func forget() {
        for row in Array(rows.keys) { unmount(row) }
        shapes = [:]
        words = [:]
        sideTap = nil
        guide.left()
        plan = nil
    }

    // MARK: Layout

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        if scroll.frame != view.bounds {
            isArranging = true
            scroll.frame = view.bounds
            if scroll.contentOffset != offset { scroll.contentOffset = offset }
            isArranging = false
        }
        arrange()
    }

    private func planNow() -> ColumnPlan {
        for (row, shape) in column.shapes.enumerated() where shape != nil { shapes[row] = shape }
        let pages = column.pages.indices.map { ColumnPlan.Page(aspect: shapes[$0], words: words[$0]) }
        return ColumnPlan(screen: column.screen, pages: pages, end: endHeight)
    }

    /// Lays the column out by all that is known now, and nothing that is read moves for it.
    private func arrange() {
        // Under two fingers the scroll view owns the column. It is laid out when they let go.
        guard isViewLoaded, column.screen.width > 0, column.screen.height > 0, !scroll.isZooming, !isTapZooming else {
            return
        }
        let new = planNow()
        // A phone that is turned puts the sheet away, and what it covered until then still says where the person was.
        let wasCovered = covered
        covered = column.covered
        guard new != plan else { return }
        // Where it is, or is on its way to: that page has been reported already.
        let there = guide.isCalled ? guide.destination : y
        if let old = plan, old.screen == new.screen, old.count == new.count {
            func correction(at offset: Double) -> Double {
                new.correction(from: old, at: offset, scale: scale, fromBelow: place.isFromBelow)
            }
            let shift = correction(at: y)
            let end = goal?.offset(in: new) ?? guide.destination + correction(at: guide.destination)
            if let first = sideTap?.offset { sideTap?.offset += CGFloat(correction(at: Double(first))) }
            plan = new
            lay(at: y + shift)
            guide.shift(by: shift, to: end)
            return
        }
        // At first, or on another screen: the page that was on its way, or the one being read and how far down it.
        let spot = goal == nil && plan?.count == new.count ? plan?.spot(at: there, covered: wasCovered, scale: scale) : nil
        let target = spot.map { new.offset(of: $0) } ?? goal?.offset(in: new) ?? new.offset(of: place.here)
        guide.left()
        guide.readingLine = new.screen.line
        plan = new
        endZoom()
        lay(at: target)
        guide.moveSoon()
        restSoon()
    }

    private func lay(at target: Double) {
        guard let plan else { return }
        isArranging = true
        let size = CGSize(width: plan.screen.width, height: plan.length)
        // Not its frame, which is nobody's to set while it is zoomed.
        content.bounds = CGRect(origin: .zero, size: size)
        content.center = CGPoint(x: size.width * scroll.zoomScale / 2, y: size.height * scroll.zoomScale / 2)
        scroll.contentSize = CGSize(width: size.width * scroll.zoomScale, height: size.height * scroll.zoomScale)
        for (row, host) in rows { host.view.frame = frame(of: row, in: plan) }
        // Past its ends the column belongs to the finger alone.
        let isFree = scroll.isTracking || scroll.isDecelerating
        let corner = CGPoint(x: isZoomed ? offset.x : 0,
                             y: isFree ? target : min(max(0, target), plan.furthest(scale: scale)))
        // The property, and not `setContentOffset`, which would end a fling.
        if scroll.contentOffset != corner { scroll.contentOffset = corner }
        offset = scroll.contentOffset
        isArranging = false
        look()
    }

    private func frame(of row: Int, in plan: ColumnPlan) -> CGRect {
        let isEnd = row == plan.count
        return CGRect(x: isEnd ? 0 : plan.screen.left, y: plan.top(of: row),
                      width: isEnd ? plan.screen.width : plan.screen.columnWidth, height: plan.height(of: row))
    }

    /// Builds the pages that have come near and lets go of the ones that are far. Says which are in sight.
    private func look() {
        guard let plan else { return }
        let kept = plan.rows(at: y, scale: scale, within: 2)
        for row in Array(rows.keys) where !kept.contains(row) { unmount(row) }
        for row in plan.rows(at: y, scale: scale, within: 1) where rows[row] == nil { mount(row, in: plan) }
        let pages = plan.pages(at: y, scale: scale)
        guard pages != inSight else { return }
        inSight = pages
        saySight()
    }

    private func saySight() {
        guard !isSightDue else { return }
        isSightDue = true
        // Pages also come into sight while SwiftUI is updating the column, when its state may not change.
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.isSightDue = false
            if let pages = self.inSight { self.column.onSight(pages) }
        }
    }

    // MARK: Pages

    private func mount(_ row: Int, in plan: ColumnPlan) {
        let host = UIHostingController(rootView: AnyView(EmptyView()))
        // The plan places the page, so nothing moves when the reader's bars come and go.
        host.safeAreaRegions = []
        host.view.backgroundColor = .clear
        host.view.frame = frame(of: row, in: plan)
        addChild(host)
        // From top to bottom, as they are read out.
        content.insertSubview(host.view, at: rows.keys.filter { $0 < row }.count)
        host.didMove(toParent: self)
        rows[row] = host
        fill(host, with: row)
    }

    private func unmount(_ row: Int) {
        guard let host = rows.removeValue(forKey: row) else { return }
        host.willMove(toParent: nil)
        host.view.removeFromSuperview()
        host.removeFromParent()
    }

    private func fill(_ host: UIHostingController<AnyView>, with row: Int) {
        if row < column.pages.count {
            host.rootView = AnyView(column.page(row) { [weak self] in self?.pageNeeds($0, on: row) }
                // The hosted page reads what the reader around it reads: Read to me's player, the text size.
                .environment(\.self, environmentValues))
        } else {
            host.rootView = AnyView(column.end()
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { [weak self] in self?.endNeeds($0) }
                .environment(\.self, environmentValues))
        }
    }

    private func pageNeeds(_ height: CGFloat?, on row: Int) {
        let new = height.map(Double.init)
        guard new != words[row] else { return }
        if let new, let old = words[row], abs(new - old) < 0.5 { return }
        words[row] = new
        arrange()
    }

    private func endNeeds(_ height: CGFloat) {
        guard abs(Double(height) - endHeight) > 0.5 else { return }
        endHeight = Double(height)
        arrange()
    }

    // MARK: Asked for from outside

    /// To the page the reader and the column have just agreed on.
    private func goToPlace() {
        guard let plan else { return }
        // Not out from under a finger.
        guard !isInHand, !scroll.isZooming, !isTapZooming else {
            isHeld = true
            return
        }
        isHeld = false
        stopCoasting()
        endZoom()
        // Read to me follows again from there, also on the page it was already reading.
        guide.left()
        let goal = Goal(position: place.here, spot: column.spot.flatMap { $0.position == place.here ? $0 : nil })
        called = goal
        slide(to: goal.offset(in: plan))
    }

    /// The finger has let go.
    private func letGo() {
        guard isHeld else { return }
        // The scroll view is still finishing when it says so.
        DispatchQueue.main.async { [weak self] in
            guard let self, self.isHeld else { return }
            self.goToPlace()
        }
    }

    private func slide(to target: Double) {
        let isMoving = !UIAccessibility.isReduceMotionEnabled && view.window != nil
        let way = abs(target - y)
        guard isMoving, way > Double(Self.longestSlide * view.bounds.height) else {
            guide.go(to: target, isAnimated: isMoving && way >= 1)
            if !guide.isCalled { restSoon() }
            return
        }
        // Pages chosen quickly one after the other share the first one's fade.
        let old = leaving == nil ? view.snapshotView(afterScreenUpdates: false) : nil
        guide.go(to: target, isAnimated: false)
        restSoon()
        guard let old else { return }
        old.isUserInteractionEnabled = false
        view.addSubview(old)
        leaving = old
        UIView.animate(withDuration: 0.25) { old.alpha = 0 } completion: { _ in old.removeFromSuperview() }
    }

    private func stopCoasting() {
        guard scroll.isDecelerating else { return }
        isArranging = true
        scroll.setContentOffset(offset, animated: false)
        isArranging = false
    }

    // MARK: Scrolling by hand

    func scrollViewDidScroll(_ scrollView: UIScrollView) {
        guard !isArranging else { return }
        offset = scroll.contentOffset
        look()
        // The guide says nothing when it has arrived.
        if guide.isMovingIt, isArriving { restSoon() }
        guard !guide.isMovingIt, !scroll.isZooming, !isTapZooming, !isHeld else { return }
        personMoves()
        report()
    }

    func scrollViewWillBeginDragging(_ scrollView: UIScrollView) {
        isTapZooming = false
        personMoves()
    }

    func scrollViewDidEndDragging(_ scrollView: UIScrollView, willDecelerate decelerate: Bool) {
        letGo()
        if !decelerate { restSoon() }
    }

    func scrollViewDidEndDecelerating(_ scrollView: UIScrollView) {
        restSoon()
    }

    /// The system has brought a button into sight for the keyboard.
    func scrollViewDidEndScrollingAnimation(_ scrollView: UIScrollView) {
        restSoon()
    }

    /// Once what moves the column has finished, and unless something else moves it by then.
    private func restSoon(after delay: TimeInterval = 0) {
        guard !isRestDue else { return }
        isRestDue = true
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
            guard let self else { return }
            self.isRestDue = false
            guard let plan = self.plan, !self.isHeld, !self.scroll.isDragging, !self.scroll.isDecelerating,
                  !self.scroll.isZooming, !self.isTapZooming else { return }
            // Its last frames may no longer move it by a whole pixel.
            guard !self.guide.isCalled else {
                if self.isArriving { self.restSoon(after: 0.05) }
                return
            }
            let isByHand = self.isMovedByHand
            self.isMovedByHand = false
            self.column.onRest(plan.rest(at: self.y, covered: self.column.covered, scale: self.scale), isByHand)
        }
    }

    /// The guide has all but reached the place that was asked for.
    private var isArriving: Bool { guide.isCalled && abs(y - guide.destination) < 0.5 }

    fileprivate var spotNow: ColumnPlan.Spot? {
        plan?.spot(at: guide.isCalled ? guide.destination : y, covered: column.covered, scale: scale)
    }

    /// The person has the column now, and it stays where they put it.
    private func personMoves() {
        personTakes()
        guard column.hidesBars, !hasSaidScrolling else { return }
        hasSaidScrolling = true
        column.onScroll()
    }

    private func personTakes() {
        isMovedByHand = true
        called = nil
        guide.personMoved()
    }

    /// Says which page is being read, when that is another one than before.
    private func report() {
        guard let plan else { return }
        let position = plan.position(at: y, covered: column.covered, scale: scale)
        if place.reached(position) { column.onPage(position, .scroll) }
    }

    /// A tap at the side, or a key. The page it leads to is reported at once, and the column follows.
    func step(_ step: ColumnStep) {
        guard let plan, !isInHand, !scroll.isZooming, !isTapZooming else { return }
        // Several taps go as far as they say, also while the first is still on its way.
        let target = plan.offset(after: step, from: guide.isCalled ? guide.destination : y, covered: column.covered,
                                 scale: scale)
        stopCoasting()
        personMoves()
        let position = plan.position(at: target, covered: column.covered, scale: scale)
        if place.reached(position) { column.onPage(position, .edgeTap) }
        slide(to: target)
    }

    /// A tap on the clock. It leaves the bars alone, because the way back stands on them.
    func scrollViewShouldScrollToTop(_ scrollView: UIScrollView) -> Bool {
        guard let plan, plan.count > 0, y > 0, !isTapZooming else { return false }
        personTakes()
        endZoom()
        let first = ReaderPosition(page: 0)
        // Said before it moves, while where it was can still be told.
        if place.reached(first) { column.onPage(first, .clock) }
        slide(to: 0)
        // The scroll view's own way there would stop at the first page whose height it did not know.
        return false
    }

    // MARK: Zoom

    func viewForZooming(in scrollView: UIScrollView) -> UIView? {
        // The End card is words and buttons. A column that is still a little closer can always go back. The scale is the
        // view's own: the scroll view asks here whenever its `zoomScale` is read, so reading that here would never end.
        place.here.isAtEnd && content.transform.a == 1 ? nil : content
    }

    func scrollViewWillBeginZooming(_ scrollView: UIScrollView, with view: UIView?) {
        guide.personMoved()
    }

    func scrollViewDidZoom(_ scrollView: UIScrollView) {
        updateZoomed()
    }

    func scrollViewDidEndZooming(_ scrollView: UIScrollView, with view: UIView?, atScale scale: CGFloat) {
        guard !isArranging else { return }
        isTapZooming = false
        isMovedByHand = true
        offset = scroll.contentOffset
        // Almost back is back.
        if scale <= 1.01 { endZoom() }
        guide.fitRing()
        // Pictures may have come meanwhile.
        arrange()
        look()
        if isHeld { letGo() } else { report() }
        restSoon()
    }

    private func updateZoomed() {
        let zoomed = scroll.zoomScale > 1.01
        guard zoomed != isZoomed else { return }
        isZoomed = zoomed
        // The zoom also ends while SwiftUI is updating the column, when its state may not change.
        Task { @MainActor [weak self] in self?.column.onZoomChange(zoomed) }
    }

    /// Back at its own size at once, with what was in the middle of the screen still there.
    private func endZoom() {
        guard let plan, scroll.zoomScale != 1 else { return }
        let target = plan.offset(leaving: y, scale: scale)
        isArranging = true
        scroll.setZoomScale(1, animated: false)
        isArranging = false
        updateZoomed()
        lay(at: target)
        guide.fitRing()
    }

    /// Double tap: closer to `point`, or back to the whole width.
    private func toggleZoom(at point: CGPoint) {
        guard let plan, viewForZooming(in: scroll) != nil else { return }
        guide.personMoved()
        stopCoasting()
        let area: CGRect
        if isZoomed {
            area = CGRect(x: 0, y: plan.offset(leaving: y, scale: scale), width: plan.screen.width, height: plan.screen.height)
        } else {
            let target = content.convert(point, from: view)
            let size = CGSize(width: scroll.bounds.width / Self.doubleTapScale,
                              height: scroll.bounds.height / Self.doubleTapScale)
            area = CGRect(x: target.x - size.width / 2, y: target.y - size.height / 2, width: size.width, height: size.height)
        }
        let isAnimated = !UIAccessibility.isReduceMotionEnabled && view.window != nil
        isTapZooming = true
        scroll.zoom(to: area, animated: isAnimated)
        if !isAnimated { scrollViewDidEndZooming(scroll, with: content, atScale: scroll.zoomScale) }
    }

    // MARK: Taps

    /// The column goes on at once. Only when a second tap follows does it come to light that the two were a double tap.
    @objc private func tappedEdge(_ recognizer: UITapGestureRecognizer) {
        guard let touch = sideTouch else { return }
        if let first = sideTap, sideTaps.completes(touch) {
            sideTaps.tapped(touch, opens: false)
            takeBack(first)
            return
        }
        let point = CGPoint(x: touch.x, y: touch.y)
        guard zone(at: point) != .middle else { return }
        sideTaps.tapped(touch, opens: true)
        sideTap = SideTap(point: point, offset: offset.y, position: place.here, goBack: column.wayBack(place.here))
        step(.screen)
    }

    private func takeBack(_ first: SideTap) {
        sideTap = nil
        guide.personMoved()
        guide.go(to: Double(first.offset), isAnimated: false)
        // The reader is back on that page in a moment, which asks nothing of the column.
        _ = place.reached(first.position)
        first.goBack()
        column.onDoubleTap()
        toggleZoom(at: first.point)
    }

    @objc private func tappedMiddle(_ recognizer: UITapGestureRecognizer) {
        column.onMiddleTap()
    }

    @objc private func doubleTapped(_ recognizer: UITapGestureRecognizer) {
        column.onDoubleTap()
        toggleZoom(at: recognizer.location(in: view))
    }

    private func zone(at point: CGPoint) -> ReaderTapZone {
        ReaderTapZone(x: Double(point.x), width: Double(view.bounds.width), rightToLeft: false)
    }

    /// Whether there are buttons there: on the End card, or on a page without its picture. Such a page takes the taps
    /// beside its buttons too.
    private func hasOwnTaps(at point: CGPoint) -> Bool {
        guard let plan else { return false }
        let place = content.convert(point, from: view)
        let row = plan.row(at: Double(place.y))
        guard rows[row]?.view.frame.contains(place) == true else { return false }
        return row == plan.count || column.hasControls(row)
    }

    func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        // A finger that stops the column means no more than that.
        guard !scroll.isDecelerating else { return false }
        let point = touch.location(in: view)
        let tap = EdgeTaps.Tap(time: touch.timestamp, x: Double(point.x), y: Double(point.y))
        // The second half of a double tap goes where the first one went, whatever has come under the finger since.
        let isSecondAtSide = sideTap != nil && sideTaps.completes(tap)
        guard isSecondAtSide || !hasOwnTaps(at: point) else { return false }
        // From close by the middle is everywhere.
        let isInMiddle = isZoomed || zone(at: point) == .middle
        let isSide = isSecondAtSide || !(isInMiddle || sideTaps.completesInMiddle(tap))
        if recognizer === edgeTap {
            if isSide { sideTouch = tap }
        } else if recognizer === doubleTap, isInMiddle, !isSide {
            sideTaps.touchedMiddle(tap)
        }
        return recognizer === edgeTap ? isSide : !isSide
    }

    /// The column has gone on under the first of two taps, and may have brought a button there, which the second one does
    /// not mean.
    private func keepsTouch(at point: CGPoint, time: TimeInterval) -> Bool {
        sideTap != nil && hasOwnTaps(at: point)
            && sideTaps.completes(EdgeTaps.Tap(time: time, x: Double(point.x), y: Double(point.y)))
    }
}

/// The column's own view, which can claim a touch from the button under it.
private final class ReaderColumnSurface: UIView {
    var keepsTouch: ((CGPoint, TimeInterval) -> Bool)?

    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        if let event, bounds.contains(point), keepsTouch?(point, event.timestamp) == true { return self }
        return super.hitTest(point, with: event)
    }
}
