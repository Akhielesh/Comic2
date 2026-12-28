import SwiftUI
import UIKit

/// One leaf of the book (a page, a spread or the End card): its SwiftUI content in a scroll view that zooms it, scrolls
/// a page longer than the screen, and carries the shadow a turn casts on it. At rest and unzoomed the scroll view has
/// nowhere to scroll sideways, so every sideways drag belongs to the pager.
@MainActor
final class ReaderLeafController: UIViewController, UIScrollViewDelegate {
    let index: Int
    let scroll = UIScrollView()
    /// Called when the leaf goes from its natural size to zoomed, or back.
    var onZoomChange: ((Bool) -> Void)?
    private(set) var isZoomed = false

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
                // The hosted page reads what the reader around it reads: Read to Me's player, the room, the text size.
                .environment(\.self, environment)
        )
    }

    // MARK: Layout

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        guard view.bounds.size != laidOutSize else { return }
        laidOutSize = view.bounds.size
        resetZoom()
        scroll.frame = view.bounds
        shade.frame = view.bounds
        layoutContent()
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
        let zoomed = scrollView.zoomScale > 1.01
        guard zoomed != isZoomed else { return }
        isZoomed = zoomed
        onZoomChange?(zoomed)
    }

    func scrollViewDidEndZooming(_ scrollView: UIScrollView, with view: UIView?, atScale scale: CGFloat) {
        // Almost back is back, so the next swipe turns the page.
        if scale != 1 && scale <= 1.01 { resetZoom() }
        if !isZoomed { layoutContent() }
    }

    /// Double-tap: closer to `point` (in this leaf's own coordinates), or back to the whole page.
    func toggleZoom(at point: CGPoint, animated: Bool) {
        guard canZoom else { return }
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

    func resetZoom() {
        guard scroll.zoomScale != 1 else { return }
        scroll.setZoomScale(1, animated: false)
        layoutContent()
    }

    /// Whether the zoomed page still has room to pan for a finger moving by `dx`. When it has none, the same swipe
    /// turns the page.
    func canPan(by dx: CGFloat) -> Bool {
        let offset = scroll.contentOffset.x
        return dx > 0 ? offset > 1 : offset < scroll.contentSize.width - scroll.bounds.width - 1
    }
}
