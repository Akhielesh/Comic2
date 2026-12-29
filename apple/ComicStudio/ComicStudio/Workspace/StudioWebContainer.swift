import UIKit
import WebKit

/// A plain view holding the web view edge to edge. Moving the web view into another container keeps its page.
final class StudioWebContainer: UIView {
    weak var session: StudioSession? {
        didSet { edge.isEnabled = session != nil }
    }
    var onRelease: (() -> Void)?
    private let edge = UIScreenEdgePanGestureRecognizer()
    private weak var held: WKWebView?

    override init(frame: CGRect) {
        super.init(frame: frame)
        edge.edges = .left
        edge.isEnabled = false
        edge.addTarget(self, action: #selector(swiped(_:)))
        addGestureRecognizer(edge)
    }

    required init?(coder: NSCoder) {
        fatalError("StudioWebContainer is made in code only.")
    }

    /// Takes the web view once. A container that is on its way out never takes it back from the one that has it now.
    func hold(_ webView: WKWebView) {
        guard held !== webView else { return }
        held?.removeFromSuperview()
        held = webView
        webView.removeFromSuperview()
        webView.frame = bounds
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.scrollView.panGestureRecognizer.require(toFail: edge)
        addSubview(webView)
    }

    /// One swipe is one Back, once the finger lifts after a clear move inwards.
    @objc private func swiped(_ gesture: UIScreenEdgePanGestureRecognizer) {
        guard gesture.state == .ended,
              gesture.translation(in: self).x > 60 || gesture.velocity(in: self).x > 500 else { return }
        session?.goBack()
    }

    override func accessibilityPerformEscape() -> Bool {
        guard let session else { return false }
        session.escape()
        return true
    }
}
