import UIKit
import WebKit

/// A plain view holding the web view edge to edge. Moving the web view into another container keeps its page. A swipe from
/// the left edge starts here: over the Studio's start the workspace follows it (`WorkspaceSwipe`), anywhere else it is one
/// Back once the finger lifts.
final class StudioWebContainer: UIView, UIGestureRecognizerDelegate {
    weak var session: StudioSession? {
        didSet { edge.isEnabled = session != nil }
    }
    /// Moves the workspace this view is in.
    weak var swipe: WorkspaceSwipe?
    /// The app's own words stand over the page, which must not take what is meant for them.
    var isCovered = false
    var onRelease: (() -> Void)?
    private let edge = UIScreenEdgePanGestureRecognizer()
    private weak var held: WKWebView?
    /// What the swipe under way does, decided as it began.
    private var step = StudioBack.Step.ignore
    private var followsFinger = false

    override init(frame: CGRect) {
        super.init(frame: frame)
        // Left in every language: the Studio's page is laid out from left to right.
        edge.edges = .left
        edge.isEnabled = false
        edge.delegate = self
        edge.addTarget(self, action: #selector(swiped(_:)))
        addGestureRecognizer(edge)
    }

    required init?(coder: NSCoder) {
        fatalError("StudioWebContainer is made in code only.")
    }

    /// The workspace is under a finger, or on its way from where the finger left it.
    var isMoving: Bool { swipe?.isMoving == true }

    /// Takes the web view once. A container that is on its way out never takes it back from the one that has it now.
    func hold(_ webView: WKWebView) {
        guard held !== webView else { return }
        held?.removeFromSuperview()
        held = webView
        webView.removeFromSuperview()
        webView.frame = bounds
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        addSubview(webView)
    }

    /// The web view's own gestures wait until it is clear that a finger at the edge does not swipe: the page would scroll
    /// under it, and one that rests there a moment first would count as a press, which ends the swipe. For a finger that
    /// comes down anywhere else the swipe is out at once.
    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                           shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
        guard gestureRecognizer === edge, let held, let view = other.view else { return false }
        return view.isDescendant(of: held)
    }

    @objc private func swiped(_ gesture: UIScreenEdgePanGestureRecognizer) {
        // Measured in the window, which stays where it is while this view moves.
        let finger = gesture.translation(in: window).x
        let velocity = gesture.velocity(in: window).x
        switch gesture.state {
        case .began:
            begin()
            if followsFinger { swipe?.move(finger: finger) }
        case .changed:
            if followsFinger { swipe?.move(finger: finger) }
        case .ended:
            if followsFinger {
                swipe?.end(velocity: velocity)
            } else if StudioSwipe.isStepBack(finger: finger, velocity: velocity) {
                session?.goBack(step)
            }
        case .cancelled, .failed:
            if followsFinger { swipe?.comeBack() }
        default:
            break
        }
    }

    private func begin() {
        step = session?.backStep ?? .ignore
        followsFinger = false
        guard step == .closeWorkspace, let swipe, !UIAccessibility.isReduceMotionEnabled else { return }
        followsFinger = swipe.begin(width: bounds.width)
        if followsFinger {
            endEditing(true)
        } else {
            // It is leaving already.
            step = .ignore
        }
    }

    /// The page takes no taps while it moves or stands behind the app's words; the swipe still starts here.
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        let hit = super.hitTest(point, with: event)
        return hit != nil && (isCovered || isMoving) ? self : hit
    }

    override func accessibilityPerformEscape() -> Bool {
        guard let session else { return false }
        session.escape()
        return true
    }
}
