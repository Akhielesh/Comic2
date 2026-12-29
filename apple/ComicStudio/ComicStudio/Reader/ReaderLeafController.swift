import SwiftUI
import UIKit

/// A place on a page's artwork, under a finger.
struct ReaderSpot {
    /// The page's id.
    let page: String
    /// From the artwork's top left corner, in points of the whole page. Just beside the art it lies outside.
    let point: CGPoint
    let art: CGSize

    fileprivate var distanceFromArt: CGFloat {
        hypot(max(-point.x, 0, point.x - art.width), max(-point.y, 0, point.y - art.height))
    }
}

/// One leaf of the book (a page, a spread or the End card): its SwiftUI content in a scroll view that zooms it, scrolls
/// a page longer than the screen, and carries the shadow a turn casts on it. At rest and unzoomed the scroll view has
/// nowhere to scroll sideways, so every sideways drag belongs to the pager. While Read to me reads the leaf, its
/// `guide` moves it.
@MainActor
final class ReaderLeafController: UIViewController, UIScrollViewDelegate {
    let index: Int
    let scroll = ReaderLeafScrollView()
    /// Called when the leaf goes from its natural size to zoomed, or back.
    var onZoomChange: ((Bool) -> Void)?
    /// By the person. A leaf that only the reading has brought closer still turns like a whole one.
    private(set) var isZoomed = false
    /// No turn is moving the leaf, so the reading may.
    var isAtRest: Bool {
        get { scroll.guide.isAtRest }
        set { scroll.guide.isAtRest = newValue }
    }

    private let host = UIHostingController(rootView: AnyView(EmptyView()))
    private let shade = UIView()
    private var canZoom = true
    private var contentHeight: CGFloat = 0
    private var laidOutSize = CGSize.zero

    private static let doubleTapScale: CGFloat = 2.2

    init(index: Int) {
        self.index = index
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not used")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        scroll.delegate = self
        scroll.minimumZoomScale = 1
        scroll.maximumZoomScale = 4
        // Zooming out past the page would show it adrift in a corner before springing back.
        scroll.bouncesZoom = false
        scroll.showsHorizontalScrollIndicator = false
        scroll.showsVerticalScrollIndicator = false
        scroll.contentInsetAdjustmentBehavior = .never
        scroll.backgroundColor = .clear
        view.addSubview(scroll)

        // The reader places the page itself, so nothing moves when its bars come and go.
        host.safeAreaRegions = []
        host.view.backgroundColor = .clear
        addChild(host)
        scroll.addSubview(host.view)
        host.didMove(toParent: self)
        scroll.guide.content = host.view
        scroll.guide.onWhole = { [weak self] in self?.layoutContent() }

        shade.backgroundColor = .black
        shade.alpha = 0
        shade.isUserInteractionEnabled = false
        view.addSubview(shade)
    }

    /// Shows `content`, which is as wide as the leaf and reports its own height.
    func show(_ content: AnyView, environment: EnvironmentValues, canZoom: Bool, paper: UIColor) {
        loadViewIfNeeded()
        self.canZoom = canZoom
        view.backgroundColor = paper
        host.rootView = AnyView(
            content
                .onGeometryChange(for: CGFloat.self) { proxy in proxy.size.height } action: { [weak self] height in
                    self?.contentHeightChanged(height)
                }
                // The hosted page reads what the reader around it reads: Read to me's player, the room, the text size.
                .environment(\.self, environment)
        )
    }

    // MARK: Layout

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        guard view.bounds.size != laidOutSize else { return }
        laidOutSize = view.bounds.size
        putAway()
        scroll.frame = view.bounds
        shade.frame = view.bounds
        layoutContent()
        scroll.guide.moveSoon()
    }

    private func contentHeightChanged(_ height: CGFloat) {
        guard abs(height - contentHeight) > 0.5 else { return }
        contentHeight = height
        // While zoomed the scroll view owns the content's frame; it settles when the page returns to its size.
        if !isZoomed { layoutContent() }
    }

    private func layoutContent() {
        guard laidOutSize.width > 0, scroll.zoomScale == 1 else { return }
        let size = CGSize(width: laidOutSize.width, height: max(laidOutSize.height, contentHeight))
        host.view.frame = CGRect(origin: .zero, size: size)
        scroll.contentSize = size
        // The reading may have left it a little past its edge.
        if size.height <= laidOutSize.height { scroll.contentOffset = .zero }
    }

    // MARK: Turning

    var shadeOpacity: CGFloat {
        get { shade.alpha }
        set { shade.alpha = newValue }
    }

    // MARK: Zoom

    func viewForZooming(in scrollView: UIScrollView) -> UIView? {
        canZoom ? host.view : nil
    }

    func scrollViewDidZoom(_ scrollView: UIScrollView) {
        updateZoomed()
    }

    private func updateZoomed() {
        let zoomed = scroll.zoomScale > 1.01 && !scroll.guide.isLeading
        guard zoomed != isZoomed else { return }
        isZoomed = zoomed
        onZoomChange?(zoomed)
    }

    func scrollViewWillBeginDragging(_ scrollView: UIScrollView) {
        personTakesOver()
    }

    func scrollViewWillBeginZooming(_ scrollView: UIScrollView, with view: UIView?) {
        personTakesOver()
    }

    private func personTakesOver() {
        scroll.guide.personMoved()
        updateZoomed()
    }

    func scrollViewDidEndZooming(_ scrollView: UIScrollView, with view: UIView?, atScale scale: CGFloat) {
        guard !scroll.guide.isMovingIt else { return }
        // Almost back is back, so the next swipe turns the page.
        if scale != 1 && scale <= 1.01 { resetZoom() }
        if !isZoomed { layoutContent() }
        scroll.guide.fitRing()
    }

    /// Double-tap: closer to `point` (in this leaf's own coordinates), or back to the whole page.
    func toggleZoom(at point: CGPoint, animated: Bool) {
        guard canZoom else { return }
        personTakesOver()
        if isZoomed {
            scroll.setZoomScale(1, animated: animated)
            if !animated { layoutContent() }
            return
        }
        let target = host.view.convert(point, from: view)
        let size = CGSize(width: scroll.bounds.width / Self.doubleTapScale,
                          height: scroll.bounds.height / Self.doubleTapScale)
        scroll.zoom(to: CGRect(x: target.x - size.width / 2, y: target.y - size.height / 2,
                               width: size.width, height: size.height), animated: animated)
    }

    /// Where on the leaf's pages `point` lies (in this leaf's own coordinates): on the page under it, or the nearest one.
    /// Nil where no page can come closer to its panels.
    func spot(at point: CGPoint) -> ReaderSpot? {
        Self.followers(in: host.view).filter { $0.canZoom }.map { follower in
            ReaderSpot(page: follower.pageID, point: view.convert(point, to: follower), art: follower.bounds.size)
        }
        .min { $0.distanceFromArt < $1.distanceFromArt }
    }

    /// Each one lies on its page's artwork and is as large.
    private static func followers(in view: UIView) -> [PanelFollowerView] {
        if let follower = view as? PanelFollowerView { return [follower] }
        return view.subviews.flatMap { followers(in: $0) }
    }

    /// The leaf is about to be turned away. A zoom of the person's ends now; the reading's goes with the leaf and ends
    /// out of sight.
    func willTurnAway() {
        if !scroll.guide.isLeading { resetZoom() }
    }

    /// The leaf is out of sight, or laid out anew: whole again, and the reading's when it is read again.
    func putAway() {
        scroll.guide.left()
        resetZoom()
    }

    private func resetZoom() {
        guard scroll.zoomScale != 1 else { return }
        scroll.setZoomScale(1, animated: false)
        layoutContent()
    }
}
