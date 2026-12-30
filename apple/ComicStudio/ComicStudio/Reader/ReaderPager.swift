import SwiftUI
import UIKit

/// What two taps on one place do.
enum ReaderDoubleTap: Equatable {
    /// This panel comes closer.
    case panel(PanelTour.Stop)
    /// A panel is close: back to the whole page.
    case wholePage
    /// The page comes closer around the finger, or back to its size. `onPanel`: on a panel that already shows as large as
    /// it can without leaving the screen.
    case finger(onPanel: Bool)
}

/// The surface that turns the book's leaves: it follows the finger, animates turns asked for from outside, zooms, and
/// reports taps. The SwiftUI side owns the position; the pager shows `index` and reports every turn made by hand.
struct ReaderPager: UIViewControllerRepresentable {
    let leaves: ReaderLeaves
    let index: Int
    /// The page itself: in a spread, the one of the two whose place is kept.
    let position: ReaderPosition
    let rendering: PageTurnRendering
    let rightToLeft: Bool
    let colorScheme: ColorScheme
    let paper: UIColor
    /// The content of the leaf at an index.
    let leaf: (Int) -> AnyView
    /// Whether a leaf holds buttons of its own, which then get every tap on it.
    let hasControls: (Int) -> Bool
    /// Whether a leaf's artwork is decoded, or has failed: a failed page never holds a turn.
    let isReady: (Int) -> Bool
    let onTurn: (Int, ReaderTurnSource) -> Void
    /// VoiceOver's Pages rotor has gone to a page.
    let onRotor: (ReaderPosition) -> Void
    /// The accessibility identifier of a page's artwork.
    let nameOfPage: (Int) -> String
    let onMiddleTap: () -> Void
    /// What a double tap does now at a place on the shown leaf.
    let doubleTap: (ReaderSpot?) -> ReaderDoubleTap
    /// A double tap asked for a panel or the whole page. The page's own zoom is the pager's.
    let onDoubleTap: (ReaderDoubleTap) -> Void
    /// A tap at the side; true when it went to another panel instead of turning.
    let onSideTap: (_ forward: Bool) -> Bool
    /// Asked before a first tap at the side does anything: the way back to this place, for when that tap turns out to be
    /// half of a double tap.
    let wayBack: (ReaderPosition) -> () -> Void
    let onZoomChange: (Bool) -> Void
    /// A Paper turn under the finger crossed the point where it will turn.
    let onPaperCommit: () -> Void
    /// VoiceOver's two-finger scrub closes the comic.
    let onEscape: () -> Void

    func makeUIViewController(context: Context) -> ReaderPagerController {
        ReaderPagerController(pager: self, environment: context.environment)
    }

    func updateUIViewController(_ controller: ReaderPagerController, context: Context) {
        controller.update(self, environment: context.environment)
    }

    /// Fills what it is offered; the pages inside never ask for a size of their own.
    func sizeThatFits(_ proposal: ProposedViewSize, uiViewController: ReaderPagerController,
                      context: Context) -> CGSize? {
        proposal.replacingUnspecifiedDimensions()
    }
}

/// Flip, Slide, Fade and instant turns move the leaves themselves, posed by `PageTurnMotion`; the leaf shown and both
/// its neighbours stay in the view tree, laid out and decoded, so a turn never starts on an empty page. Paper is the
/// system's page curl, whose neighbours are laid out ahead too.
@MainActor
final class ReaderPagerController: UIViewController, UIGestureRecognizerDelegate, UIPageViewControllerDataSource,
    UIPageViewControllerDelegate {
    /// A turn being dragged or animated.
    private struct Turn {
        let from: Int
        let to: Int
        var progress: Double
        /// Whether it moves one leaf in the comic's own style; a jump across the book fades instead.
        let rendering: PageTurnRendering

        var isForward: Bool { to > from }
    }

    /// The first of what may be two taps at the side.
    private struct SideTap {
        let place: CGPoint
        /// Where the reader was before it, and how to be there again.
        let leaf: Int
        let goBack: () -> Void
        /// What a second one does.
        let double: ReaderDoubleTap
    }

    private static let perspective: CGFloat = 1600
    /// How long a tapped turn waits for the next page to be decoded.
    private static let readyWait = 0.3

    private var pager: ReaderPager
    private var environmentValues: EnvironmentValues
    private var leafControllers: [Int: ReaderLeafController] = [:]
    /// The leaf on screen, or the one a turn is about to settle on.
    private var shown: Int
    private var turn: Turn?
    private var animator: UIViewPropertyAnimator?
    private var waiting: Task<Void, Never>?
    private var curl: UIPageViewController?
    private var curlIsMoving = false
    private var curlPassedCommit = false
    /// The leaf asked for while a page was still curling; it is turned to once that page lands.
    private var queuedLeaf: Int?
    private var sideTaps = EdgeTaps()
    private var sideTap: SideTap?
    /// The touch the side was given last.
    private var sideTouch: EdgeTaps.Tap?
    /// A double tap at the side while the page was still curling; its turn is taken back once the page lands.
    private var queuedTakeBack: SideTap?
    /// Where the Pages rotor is, until the reader around the pager knows.
    private var rotorPosition: ReaderPosition?

    private let pan = UIPanGestureRecognizer()
    private let edgeTap = UITapGestureRecognizer()
    private let middleTap = UITapGestureRecognizer()
    private let doubleTap = UITapGestureRecognizer()

    init(pager: ReaderPager, environment: EnvironmentValues) {
        self.pager = pager
        environmentValues = environment
        shown = pager.index
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not used")
    }

    override func loadView() {
        let surface = ReaderPagerSurface()
        surface.clipsToBounds = true
        surface.scroll = { [weak self] forward in self?.turnFromVoiceOver(forward: forward) ?? false }
        surface.isRightToLeft = { [weak self] in self?.pager.rightToLeft ?? false }
        surface.keepsTouch = { [weak self] point, time in self?.keepsTouch(at: point, time: time) ?? false }
        view = surface
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        pan.addTarget(self, action: #selector(panned(_:)))
        pan.maximumNumberOfTouches = 1
        // Two fingers on a trackpad turn like a finger on the glass.
        pan.allowedScrollTypesMask = .continuous
        edgeTap.addTarget(self, action: #selector(tappedEdge(_:)))
        middleTap.addTarget(self, action: #selector(tappedMiddle(_:)))
        doubleTap.addTarget(self, action: #selector(doubleTapped(_:)))
        doubleTap.numberOfTapsRequired = 2
        // Only the middle waits to see whether a second tap follows: a tap at the edge turns at once.
        middleTap.require(toFail: doubleTap)
        for recognizer in [pan, edgeTap, middleTap, doubleTap] {
            recognizer.delegate = self
            view.addGestureRecognizer(recognizer)
        }
        view.accessibilityCustomRotors = [
            UIAccessibilityCustomRotor(name: "Pages") { [weak self] search in
                self?.turnFromRotor(forward: search.searchDirection == .next)
            }
        ]
        applyAppearance()
        rebuild()
    }

    // MARK: Updates from SwiftUI

    func update(_ newPager: ReaderPager, environment: EnvironmentValues) {
        let old = pager
        pager = newPager
        if newPager.position != old.position {
            rotorPosition = nil
            queuedTakeBack = nil
        }
        environmentValues = environment
        guard isViewLoaded else {
            shown = newPager.index
            return
        }
        applyAppearance()
        let changesLayout = old.leaves != newPager.leaves || old.rightToLeft != newPager.rightToLeft
            || (old.rendering == .paper) != (newPager.rendering == .paper)
        if changesLayout {
            shown = newPager.index
            rebuild()
            return
        }
        for controller in leafControllers.values { fill(controller) }
        if newPager.index != shown {
            move(to: newPager.index)
        } else {
            // The reader went back to the page that is still landing: nothing is left to turn to.
            queuedLeaf = nil
        }
    }

    private func applyAppearance() {
        // The room can differ from the system's appearance; the hosted pages follow this controller.
        overrideUserInterfaceStyle = pager.colorScheme == .dark ? .dark : .light
        view.backgroundColor = pager.paper
    }

    private func fill(_ controller: ReaderLeafController) {
        let isEnd = pager.leaves.pages(at: controller.index).isEmpty
        controller.show(pager.leaf(controller.index), environment: environmentValues, canZoom: !isEnd,
                        paper: pager.paper)
    }

    /// Starts again on the leaf to show: at first, and when the leaves themselves change (a spread opened, the
    /// edition has other pages) or Paper is chosen or left.
    private func rebuild() {
        stopTurn()
        sideTap = nil
        queuedTakeBack = nil
        if let curl {
            curl.willMove(toParent: nil)
            curl.view.removeFromSuperview()
            curl.removeFromParent()
            self.curl = nil
            curlIsMoving = false
            queuedLeaf = nil
        }
        // A zoomed leaf goes without ever returning to its size, so its zoom ends here.
        if leafControllers.values.contains(where: { $0.isZoomed }) { reportZoom(false) }
        for index in Array(leafControllers.keys) { removeLeaf(index) }
        guard pager.leaves.leaves.indices.contains(shown) else { return }
        if pager.rendering == .paper {
            startCurl()
        } else {
            settle()
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        curl?.view.frame = view.bounds
        guard curl == nil else {
            readyCurl()
            return
        }
        if leafControllers.values.contains(where: { $0.view.bounds.size != view.bounds.size }) {
            // A rotation or a new window size ends a turn where it was going.
            finishTurn()
            for controller in leafControllers.values {
                pose(controller, .flat)
                controller.view.frame = view.bounds
            }
        }
    }

    // MARK: Leaves

    private func leafController(at index: Int) -> ReaderLeafController {
        if let known = leafControllers[index] { return known }
        let controller = ReaderLeafController(index: index)
        controller.loadViewIfNeeded()
        controller.view.frame = view.bounds
        controller.onZoomChange = { [weak self] zoomed in self?.zoomChanged(zoomed, on: index) }
        // The page's own scroll view gets a drag only once the pager has passed on it.
        controller.scroll.panGestureRecognizer.require(toFail: pan)
        fill(controller)
        leafControllers[index] = controller
        return controller
    }

    /// The leaf at `index` in the view tree, below the ones already there. Only for the styles the pager draws; the
    /// page curl adds its own pages.
    @discardableResult
    private func mount(_ index: Int) -> ReaderLeafController? {
        guard pager.leaves.leaves.indices.contains(index) else { return nil }
        let controller = leafController(at: index)
        if controller.parent !== self {
            addChild(controller)
            view.insertSubview(controller.view, at: 0)
            controller.didMove(toParent: self)
        }
        return controller
    }

    private func removeLeaf(_ index: Int) {
        guard let controller = leafControllers.removeValue(forKey: index) else { return }
        guard controller.parent === self else { return }
        controller.willMove(toParent: nil)
        controller.view.removeFromSuperview()
        controller.removeFromParent()
    }

    /// At rest: the leaf shown, flat, with its neighbours ready but hidden.
    private func settle() {
        turn = nil
        let window = (shown - 1)...(shown + 1)
        for index in leafControllers.keys where !window.contains(index) { removeLeaf(index) }
        for index in window { mount(index) }
        for (index, controller) in leafControllers {
            pose(controller, .flat)
            controller.view.isHidden = index != shown
            if index != shown { controller.putAway() }
            controller.isAtRest = index == shown
        }
    }

    private func zoomChanged(_ zoomed: Bool, on index: Int) {
        guard index == shown else { return }
        setCurlPanning(!zoomed)
        reportZoom(zoomed)
    }

    private func reportZoom(_ zoomed: Bool) {
        // A turn from outside resets the zoom while SwiftUI is updating the pager, when its state may not change.
        Task { @MainActor [weak self] in self?.pager.onZoomChange(zoomed) }
    }

    // MARK: Drawing a turn

    private func pose(_ controller: ReaderLeafController, _ pose: PageTurnPose) {
        let hinge = (CGFloat(pose.hinge) - 0.5) * view.bounds.width
        var transform = CATransform3DIdentity
        if pose.angle != 0 { transform.m34 = -1 / Self.perspective }
        transform = CATransform3DTranslate(transform, CGFloat(pose.offset) + hinge, 0, 0)
        transform = CATransform3DRotate(transform, CGFloat(pose.angle) * .pi / 180, 0, 1, 0)
        transform = CATransform3DTranslate(transform, -hinge, 0, 0)
        transform = CATransform3DScale(transform, CGFloat(pose.scale), CGFloat(pose.scale), 1)
        controller.view.transform3D = transform
        controller.view.alpha = CGFloat(pose.opacity)
        controller.shadeOpacity = CGFloat(pose.shade)
    }

    private func draw(_ turn: Turn) {
        guard let leaving = leafControllers[turn.from], let arriving = leafControllers[turn.to] else { return }
        let frame = PageTurnMotion.frame(turn.rendering, progress: turn.progress, forward: turn.isForward,
                                         rightToLeft: pager.rightToLeft, width: Double(view.bounds.width))
        pose(leaving, frame.leaving)
        pose(arriving, frame.arriving)
    }

    /// Puts both leaves of a turn on screen, the moving one on top.
    private func begin(_ newTurn: Turn) {
        guard let leaving = mount(newTurn.from), let arriving = mount(newTurn.to) else { return }
        turn = newTurn
        for (index, controller) in leafControllers {
            controller.isAtRest = false
            controller.view.isHidden = index != newTurn.from && index != newTurn.to
        }
        let frame = PageTurnMotion.frame(newTurn.rendering, progress: 0, forward: newTurn.isForward,
                                         rightToLeft: pager.rightToLeft, width: Double(view.bounds.width))
        view.bringSubviewToFront(frame.arrivingIsOnTop ? arriving.view : leaving.view)
        draw(newTurn)
    }

    /// Carries a turn on to the new page, or back to the old one. `velocity` is the finger's, in widths per second
    /// towards the target.
    private func animate(to progress: Double, velocity: Double?) {
        guard let current = turn else { return }
        let remaining = abs(progress - current.progress)
        let landed = Turn(from: current.from, to: current.to, progress: progress, rendering: current.rendering)
        let animator: UIViewPropertyAnimator
        if let velocity {
            let speed = remaining > 0.01 ? min(12, max(0, velocity / remaining)) : 0
            let spring = UISpringTimingParameters(dampingRatio: 1, initialVelocity: CGVector(dx: speed, dy: 0))
            animator = UIViewPropertyAnimator(duration: 0.4, timingParameters: spring)
        } else {
            // The web's page-turn curve.
            animator = UIViewPropertyAnimator(duration: landed.rendering.duration,
                                              controlPoint1: CGPoint(x: 0.22, y: 1),
                                              controlPoint2: CGPoint(x: 0.36, y: 1))
        }
        animator.addAnimations { [weak self] in self?.draw(landed) }
        animator.addCompletion { [weak self] _ in
            guard let self else { return }
            self.animator = nil
            self.settle()
        }
        self.animator = animator
        animator.startAnimation()
    }

    /// Ends a turn that is waiting or animating, on the page it was going to.
    private func finishTurn() {
        guard turn != nil || waiting != nil || animator != nil else { return }
        stopTurn()
        settle()
    }

    private func stopTurn() {
        waiting?.cancel()
        waiting = nil
        animator?.stopAnimation(true)
        animator = nil
        turn = nil
    }

    // MARK: Turns asked for from outside

    private func move(to target: Int) {
        guard pager.leaves.leaves.indices.contains(target) else { return }
        if curl != nil {
            curlTo(target)
            return
        }
        finishTurn()
        let from = shown
        leafControllers[from]?.willTurnAway()
        // It goes as it lies, also while the next page is waited for.
        leafControllers[from]?.isAtRest = false
        shown = target
        if pager.rendering == .instant || view.window == nil {
            settle()
            return
        }
        let rendering: PageTurnRendering = abs(target - from) == 1 ? pager.rendering : .fade
        let next = Turn(from: from, to: target, progress: 0, rendering: rendering)
        if pager.isReady(target) {
            begin(next)
            animate(to: 1, velocity: nil)
            return
        }
        waiting = Task { [weak self] in
            let start = ProcessInfo.processInfo.systemUptime
            while let self, !Task.isCancelled, !self.pager.isReady(target),
                  ProcessInfo.processInfo.systemUptime - start < Self.readyWait {
                try? await Task.sleep(for: .milliseconds(40))
            }
            guard let self, !Task.isCancelled else { return }
            self.waiting = nil
            self.begin(next)
            self.animate(to: 1, velocity: nil)
        }
    }

    private func turnFromVoiceOver(forward: Bool) -> Bool {
        let target = shown + (forward ? 1 : -1)
        guard pager.leaves.leaves.indices.contains(target) else { return false }
        pager.onTurn(target, .controls)
        return true
    }

    // MARK: VoiceOver

    override func accessibilityPerformEscape() -> Bool {
        pager.onEscape()
        return true
    }

    /// Two fingers tapped twice: Read to me, while it is on. Without it the gesture is the system's, for music.
    override func accessibilityPerformMagicTap() -> Bool {
        guard let narrator = environmentValues.readToMeNarrator, narrator.queue.isActive else {
            return super.accessibilityPerformMagicTap()
        }
        narrator.togglePlay()
        return true
    }

    /// The next page of the rotor, on screen at once: VoiceOver goes to what it is given, so there is no turn to watch.
    private func turnFromRotor(forward: Bool) -> UIAccessibilityCustomRotorItemResult? {
        guard !curlIsMoving,
              let target = pager.leaves.entry(forward: forward, from: rotorPosition ?? pager.position) else { return nil }
        let leaf = pager.leaves.index(of: target)
        if leaf != shown { jump(to: leaf) }
        guard let controller = leafControllers[shown] else { return nil }
        controller.view.layoutIfNeeded()
        rotorPosition = target
        pager.onRotor(target)
        // The page has another name while it waits for its picture, and none where it only says why there is none.
        let name = target.isAtEnd ? nil : pager.nameOfPage(target.page)
        let page = name.flatMap {
            Self.element(in: controller.view, named: $0)
                ?? Self.element(in: controller.view, named: PublishedBookPage.waitingIdentifier(of: $0))
        }
        let place: NSObject = page ?? Self.element(in: controller.view, named: nil) ?? controller.view
        return UIAccessibilityCustomRotorItemResult(targetElement: place, targetRange: nil)
    }

    private func jump(to target: Int) {
        guard let curl else {
            finishTurn()
            shown = target
            settle()
            return
        }
        let from = shown
        leafControllers[from]?.willTurnAway()
        leafControllers[from]?.isAtRest = false
        shown = target
        curl.setViewControllers([leafController(at: target)],
                                direction: (target > from) != pager.rightToLeft ? .forward : .reverse, animated: false)
        curlLanded()
    }

    /// The element with this identifier, or without a name the first there is. SwiftUI's elements are not views, so the
    /// search goes the way VoiceOver does.
    private static func element(in root: NSObject, named name: String?) -> NSObject? {
        if let name {
            if (root as? UIAccessibilityIdentification)?.accessibilityIdentifier == name { return root }
        } else if root.isAccessibilityElement {
            return root
        }
        var parts = root.accessibilityElements ?? []
        if parts.isEmpty {
            let count = root.accessibilityElementCount()
            if count != NSNotFound { parts = (0..<max(0, count)).compactMap { root.accessibilityElement(at: $0) } }
        }
        if parts.isEmpty, let view = root as? UIView { parts = view.subviews }
        for case let part as NSObject in parts {
            if let found = element(in: part, named: name) { return found }
        }
        return nil
    }

    // MARK: The finger

    @objc private func panned(_ recognizer: UIPanGestureRecognizer) {
        let translation = Double(recognizer.translation(in: view).x)
        let velocity = Double(recognizer.velocity(in: view).x)
        let width = Double(view.bounds.width)
        let forward = PageTurnMotion.isForward(translation: translation, rightToLeft: pager.rightToLeft)
        let target = shown + (forward ? 1 : -1)
        let progress = PageTurnMotion.progress(translation: translation, forward: forward,
                                               rightToLeft: pager.rightToLeft, width: width)
        // With Reduce Motion the page turns once the finger lifts instead of following it.
        let follows = pager.rendering != .instant

        switch recognizer.state {
        case .began:
            finishTurn()
        case .changed:
            guard follows, translation != 0 else { return }
            guard pager.leaves.leaves.indices.contains(target) else {
                if turn != nil { settle() }
                if let controller = leafControllers[shown] {
                    pose(controller, PageTurnPose(offset: PageTurnMotion.resisted(translation: translation,
                                                                                  width: width)))
                }
                return
            }
            if turn?.to != target {
                if turn != nil { settle() }
                begin(Turn(from: shown, to: target, progress: progress, rendering: pager.rendering))
            }
            turn?.progress = progress
            if let turn { draw(turn) }
        case .ended:
            let turns = pager.leaves.leaves.indices.contains(target)
                && PageTurnMotion.commits(progress: progress, velocity: velocity, forward: forward,
                                          rightToLeft: pager.rightToLeft)
            guard follows else {
                if turns { pager.onTurn(target, .swipe) }
                return
            }
            guard turn != nil else {
                springBack()
                return
            }
            if turns {
                shown = target
                animate(to: 1, velocity: abs(velocity) / max(1, width))
                pager.onTurn(target, .swipe)
            } else {
                animate(to: 0, velocity: 0)
            }
        case .cancelled, .failed:
            if turn != nil { animate(to: 0, velocity: 0) } else { springBack() }
        default:
            break
        }
    }

    /// The page pulled at the first or last leaf goes back to its place.
    private func springBack() {
        guard curl == nil, let controller = leafControllers[shown] else { return }
        let animator = UIViewPropertyAnimator(duration: 0.3, dampingRatio: 1) { [weak self] in
            self?.pose(controller, .flat)
        }
        animator.addCompletion { [weak self] _ in self?.animator = nil }
        self.animator = animator
        animator.startAnimation()
    }

    /// The page turns at once. Only when a second tap follows does it come to light that the two were a double tap.
    @objc private func tappedEdge(_ recognizer: UITapGestureRecognizer) {
        guard let touch = sideTouch else { return }
        if let first = sideTap, sideTaps.completes(touch) {
            sideTaps.tapped(touch, opens: false)
            takeBack(first)
            return
        }
        let place = CGPoint(x: touch.x, y: touch.y)
        let zone = zone(at: place)
        guard zone != .middle else { return }
        let double = pager.doubleTap(spot(at: place))
        sideTaps.tapped(touch, opens: double != .finger(onPanel: false))
        // The reader may be a page ahead already, waiting for a curl to land.
        let position = pager.leaves.position(at: shown, from: pager.position) ?? pager.position
        sideTap = SideTap(place: place, leaf: shown, goBack: pager.wayBack(position), double: double)
        queuedTakeBack = nil
        guard !pager.onSideTap(zone == .next) else { return }
        let target = shown + (zone == .next ? 1 : -1)
        guard pager.leaves.leaves.indices.contains(target) else { return }
        pager.onTurn(target, .edgeTap)
    }

    /// What the first of two taps at the side did is undone, and the two do what a double tap does there.
    private func takeBack(_ first: SideTap) {
        // The page curl has to let go of its pages first.
        guard !curlIsMoving else {
            queuedTakeBack = first
            return
        }
        queuedTakeBack = nil
        if first.leaf != shown { jump(to: first.leaf) }
        first.goBack()
        perform(first.double, at: first.place)
    }

    private func perform(_ double: ReaderDoubleTap, at place: CGPoint) {
        guard case .finger = double else {
            pager.onDoubleTap(double)
            return
        }
        guard let controller = leafControllers[shown] else { return }
        controller.toggleZoom(at: view.convert(place, to: controller.view), animated: pager.rendering != .instant)
    }

    private func spot(at place: CGPoint) -> ReaderSpot? {
        guard let controller = leafControllers[shown] else { return nil }
        return controller.spot(at: view.convert(place, to: controller.view))
    }

    @objc private func tappedMiddle(_ recognizer: UITapGestureRecognizer) {
        pager.onMiddleTap()
    }

    @objc private func doubleTapped(_ recognizer: UITapGestureRecognizer) {
        let place = recognizer.location(in: view)
        // A page the person has zoomed goes back to its size, wherever the finger is.
        let isZoomed = leafControllers[shown]?.isZoomed == true
        perform(isZoomed ? .finger(onPanel: false) : pager.doubleTap(spot(at: place)), at: place)
    }

    private func zone(at point: CGPoint) -> ReaderTapZone {
        ReaderTapZone(x: Double(point.x), width: Double(view.bounds.width), rightToLeft: pager.rightToLeft)
    }

    func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        guard recognizer !== pan else { return true }
        let place = touch.location(in: view)
        let tap = EdgeTaps.Tap(time: touch.timestamp, x: Double(place.x), y: Double(place.y))
        // The second half of a double tap goes where the first one went, also over the line between side and middle, and
        // on whatever page the first one turned to.
        let isSecondAtSide = sideTap != nil && sideTaps.completes(tap)
        // A leaf with buttons takes its own taps, the ones beside its buttons too.
        guard isSecondAtSide || !pager.hasControls(shown) else { return false }
        // On a zoomed page the middle is everywhere.
        let isInMiddle = leafControllers[shown]?.isZoomed == true || zone(at: place) == .middle
        let isSide = isSecondAtSide || !(isInMiddle || sideTaps.completesInMiddle(tap))
        if recognizer === edgeTap {
            if isSide { sideTouch = tap }
        } else if recognizer === doubleTap, isInMiddle, !isSide {
            sideTaps.touchedMiddle(tap)
        }
        return recognizer === edgeTap ? isSide : !isSide
    }

    /// The page a first tap at the side has turned to may have a button under the second one, which does not mean it.
    private func keepsTouch(at point: CGPoint, time: TimeInterval) -> Bool {
        sideTap != nil && pager.hasControls(shown)
            && sideTaps.completes(EdgeTaps.Tap(time: time, x: Double(point.x), y: Double(point.y)))
    }

    func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool {
        guard recognizer === pan else { return true }
        // On a zoomed page a swipe pans and never turns (§ 5.2). The page curl follows the finger with a recognizer of
        // its own.
        guard curl == nil, leafControllers[shown]?.isZoomed != true else { return false }
        let velocity = pan.velocity(in: view)
        return abs(velocity.x) > abs(velocity.y)
    }

    // MARK: Paper

    private func startCurl() {
        // The spine is on the side the book opens from, so a right-to-left book is bound on its right.
        let spine: UIPageViewController.SpineLocation = pager.rightToLeft ? .max : .min
        let controller = UIPageViewController(transitionStyle: .pageCurl, navigationOrientation: .horizontal,
                                              options: [.spineLocation: NSNumber(value: spine.rawValue)])
        controller.dataSource = self
        controller.delegate = self
        controller.isDoubleSided = false
        controller.view.backgroundColor = .clear
        for recognizer in controller.gestureRecognizers {
            if let pan = recognizer as? UIPanGestureRecognizer {
                pan.addTarget(self, action: #selector(curled(_:)))
            } else {
                // The reader's own tap zones turn the page.
                recognizer.isEnabled = false
            }
        }
        addChild(controller)
        controller.view.frame = view.bounds
        view.addSubview(controller.view)
        controller.didMove(toParent: self)
        let leaf = leafController(at: shown)
        controller.setViewControllers([leaf], direction: .forward, animated: false)
        leaf.isAtRest = true
        curl = controller
    }

    private func setCurlPanning(_ enabled: Bool) {
        for case let pan as UIPanGestureRecognizer in curl?.gestureRecognizers ?? [] { pan.isEnabled = enabled }
    }

    private func curlTo(_ target: Int) {
        guard let curl else { return }
        guard !curlIsMoving else {
            queuedLeaf = target
            return
        }
        let from = shown
        leafControllers[from]?.willTurnAway()
        leafControllers[from]?.isAtRest = false
        shown = target
        let forward = target > from
        curlIsMoving = abs(target - from) == 1 && view.window != nil
        // A finger may not start another curl under this one.
        if curlIsMoving { setCurlPanning(false) }
        curl.setViewControllers([leafController(at: target)],
                                direction: forward != pager.rightToLeft ? .forward : .reverse,
                                animated: curlIsMoving) { [weak self] _ in
            // The page view controller is still finishing when it calls this; the next turn starts after it has.
            Task { @MainActor [weak self] in self?.curlLanded() }
        }
    }

    private func curlLanded() {
        curlIsMoving = false
        setCurlPanning(true)
        let window = (shown - 1)...(shown + 1)
        for index in leafControllers.keys where !window.contains(index) { leafControllers[index] = nil }
        for (index, controller) in leafControllers {
            if index != shown { controller.putAway() }
            controller.isAtRest = index == shown
        }
        let next = queuedLeaf
        queuedLeaf = nil
        if let first = queuedTakeBack {
            takeBack(first)
        } else if let next, next != shown {
            curlTo(next)
            return
        }
        readyCurl()
    }

    /// The system asks for the next page as the curl starts. It is laid out before that, so the finger does not wait.
    private func readyCurl() {
        guard !curlIsMoving, view.bounds.width > 0 else { return }
        for index in [shown + 1, shown - 1] where pager.leaves.leaves.indices.contains(index) {
            let controller = leafController(at: index)
            // One that is still in the page curl's hands is laid out already.
            guard controller.parent == nil else { continue }
            controller.view.frame = view.bounds
            controller.view.layoutIfNeeded()
        }
    }

    @objc private func curled(_ recognizer: UIPanGestureRecognizer) {
        let translation = Double(recognizer.translation(in: view).x)
        let forward = PageTurnMotion.isForward(translation: translation, rightToLeft: pager.rightToLeft)
        switch recognizer.state {
        case .began:
            curlPassedCommit = false
        case .changed:
            let hasPage = pager.leaves.leaves.indices.contains(shown + (forward ? 1 : -1))
            guard !curlPassedCommit, hasPage, abs(translation) > Double(view.bounds.width) / 2 else { return }
            curlPassedCommit = true
            pager.onPaperCommit()
        default:
            break
        }
    }

    /// Before and after are sides, not reading order: before is the page a finger moving right brings in.
    func pageViewController(_ controller: UIPageViewController,
                            viewControllerBefore viewController: UIViewController) -> UIViewController? {
        neighbour(of: viewController, forward: pager.rightToLeft)
    }

    func pageViewController(_ controller: UIPageViewController,
                            viewControllerAfter viewController: UIViewController) -> UIViewController? {
        neighbour(of: viewController, forward: !pager.rightToLeft)
    }

    private func neighbour(of viewController: UIViewController, forward: Bool) -> UIViewController? {
        guard let leaf = viewController as? ReaderLeafController else { return nil }
        let index = leaf.index + (forward ? 1 : -1)
        return pager.leaves.leaves.indices.contains(index) ? leafController(at: index) : nil
    }

    func pageViewController(_ controller: UIPageViewController,
                            willTransitionTo pendingViewControllers: [UIViewController]) {
        curlIsMoving = true
        leafControllers[shown]?.isAtRest = false
    }

    func pageViewController(_ controller: UIPageViewController, didFinishAnimating finished: Bool,
                            previousViewControllers: [UIViewController], transitionCompleted completed: Bool) {
        guard completed, let leaf = controller.viewControllers?.first as? ReaderLeafController else {
            curlLanded()
            return
        }
        shown = leaf.index
        // The finger's turn is the latest word, over one asked for while the page was curling.
        queuedLeaf = nil
        queuedTakeBack = nil
        pager.onTurn(leaf.index, .swipe)
        Task { @MainActor [weak self] in self?.curlLanded() }
    }

    func pageViewController(_ controller: UIPageViewController,
                            spineLocationFor orientation: UIInterfaceOrientation) -> UIPageViewController.SpineLocation {
        pager.rightToLeft ? .max : .min
    }
}

/// The pager's own view: VoiceOver's three-finger swipe turns the page. The direction it reports is the finger's.
private final class ReaderPagerSurface: UIView {
    var scroll: ((_ forward: Bool) -> Bool)?
    var isRightToLeft: (() -> Bool)?
    /// Whether a touch is the pager's, whatever lies under it.
    var keepsTouch: ((CGPoint, TimeInterval) -> Bool)?

    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        if let event, bounds.contains(point), keepsTouch?(point, event.timestamp) == true { return self }
        return super.hitTest(point, with: event)
    }

    override func accessibilityScroll(_ direction: UIAccessibilityScrollDirection) -> Bool {
        let rightToLeft = isRightToLeft?() ?? false
        switch direction {
        case .next: return scroll?(true) ?? false
        case .previous: return scroll?(false) ?? false
        case .left: return scroll?(!rightToLeft) ?? false
        case .right: return scroll?(rightToLeft) ?? false
        default: return super.accessibilityScroll(direction)
        }
    }
}
