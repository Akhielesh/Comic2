import SwiftUI
import UIKit

/// What shows under the workspace while a swipe takes it away: a still picture of the screen it was opened over. The
/// cover hides that screen, and the system draws nothing of it meanwhile. Without a picture that fits, plain paper shows.
struct WorkspaceUnderlay: UIViewControllerRepresentable {
    let isShown: Bool
    /// Who is signed in.
    let person: String?

    func makeUIViewController(context: Context) -> WorkspaceUnderlayController {
        WorkspaceUnderlayController()
    }

    func updateUIViewController(_ controller: WorkspaceUnderlayController, context: Context) {
        controller.person = person
        controller.show(isShown)
    }
}

final class WorkspaceUnderlayController: UIViewController {
    /// The picture may hold the comics of whoever was signed in when it was taken: it goes with them.
    var person: String? {
        didSet {
            guard oldValue != nil, person != oldValue else { return }
            picture?.removeFromSuperview()
            picture = nil
        }
    }

    private var picture: UIView?
    private var pictureStyle = UIUserInterfaceStyle.unspecified
    private var hasAppeared = false

    override func loadView() {
        let view = UIView(frame: .zero)
        view.clipsToBounds = true
        view.isUserInteractionEnabled = false
        self.view = view
    }

    /// The cover is on its way in, and the window still shows what it covers. A workspace that is there from the start,
    /// after a launch, was opened over nothing the person has seen; and when a reader over the workspace closes, the
    /// window shows that reader.
    override func viewIsAppearing(_ animated: Bool) {
        super.viewIsAppearing(animated)
        guard !hasAppeared else { return }
        hasAppeared = true
        guard animated || transitionCoordinator?.isAnimated == true, let window = view.window,
              let picture = window.snapshotView(afterScreenUpdates: false) else { return }
        pictureStyle = traitCollection.userInterfaceStyle
        picture.isHidden = true
        view.addSubview(picture)
        self.picture = picture
    }

    /// A picture from before a rotation, another window size or a change between light and dark is not that screen any more.
    func show(_ isShown: Bool) {
        guard let picture else { return }
        let fits = picture.bounds.size == view.window?.bounds.size
            && pictureStyle == traitCollection.userInterfaceStyle
        picture.isHidden = !(isShown && fits)
    }
}
