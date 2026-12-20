import SafariServices
import SwiftUI
import UIKit

/// A page outside DreamStream in an in-app Safari sheet (`SFSafariViewController`, R77 (c)): the person reads it
/// without leaving the app and closes it with Done or a swipe down. A view shows one with `safariSheet(item:url:)`.
/// The URL must be HTTP or HTTPS (`SFSafariViewController` refuses anything else); `WebLink`,
/// `StudioNavigationPolicy` and the reader's Open in browser (a comic's own web page) only ever send those here.
///
/// UIKit presents Safari, not a SwiftUI sheet. Safari closes itself (Done, or the swipe a sheet allows) and then
/// reports it; a SwiftUI sheet around it also closed itself when its binding was cleared, and when that came after
/// Safari had already gone, the dismissal reached the screen under the sheet and closed it too: the Studio workspace
/// or the reader went with the guide.
enum SafariSheet {
    /// The identifier UI tests find the sheet by. The system draws Safari from its own process, so XCUITest still reads
    /// the page under the sheet as tappable; this identifier is how a test knows the sheet is up. An identifier is for
    /// automation only: VoiceOver reads and moves through the sheet as before.
    static let accessibilityIdentifier = "safariSheet"

    /// One page to show, with its own identity, so the same address opened twice presents twice.
    struct Link: Identifiable, Equatable {
        let id = UUID()
        let url: URL
    }
}

extension View {
    /// Shows `item`'s page in an in-app Safari sheet while `item` is set, over whatever this view's window shows on
    /// top, and sets `item` back to nil once the person has closed Safari. Clearing `item` while Safari is up closes
    /// it; so does this view leaving the screen.
    func safariSheet<Item: Identifiable>(item: Binding<Item?>, url: @escaping (Item) -> URL) -> some View {
        background(
            SafariSheetPresenter(item: item, url: url)
                .frame(width: 0, height: 0)
                .accessibilityHidden(true)
        )
    }
}

/// Puts a `SafariSheetAnchor` in the view hierarchy and keeps it in step with `item`.
private struct SafariSheetPresenter<Item: Identifiable>: UIViewControllerRepresentable {
    @Binding var item: Item?
    let url: (Item) -> URL

    func makeUIViewController(context: Context) -> SafariSheetAnchor {
        SafariSheetAnchor()
    }

    func updateUIViewController(_ anchor: SafariSheetAnchor, context: Context) {
        let binding = $item
        anchor.onClose = { closed in
            // Only the page Safari showed is cleared; one that took its place meanwhile stays.
            if let current = binding.wrappedValue, AnyHashable(current.id) == closed {
                binding.wrappedValue = nil
            }
        }
        anchor.show(item.map { SafariSheetAnchor.Page(id: AnyHashable($0.id), url: url($0)) })
    }

    static func dismantleUIViewController(_ anchor: SafariSheetAnchor, coordinator: Void) {
        anchor.close()
    }
}

/// A view controller with an empty view, from which Safari is presented over the topmost screen and followed until it
/// closes. It never dismisses Safari once Safari has started closing itself, so a dismissal never reaches the screen
/// under it.
final class SafariSheetAnchor: UIViewController, SFSafariViewControllerDelegate,
    UIAdaptivePresentationControllerDelegate {
    struct Page {
        let id: AnyHashable
        let url: URL
    }

    /// Called with the id of the page whose Safari the person closed.
    var onClose: ((AnyHashable) -> Void)?
    /// The page Safari shows or is about to show.
    private var shown: AnyHashable?
    /// A page waiting for this view to be in a window, or for the screen on top to finish leaving.
    private var pending: Page?
    private weak var safari: SFSafariViewController?

    override func loadView() {
        let view = UIView(frame: .zero)
        view.isUserInteractionEnabled = false
        view.accessibilityElementsHidden = true
        self.view = view
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        presentPending()
    }

    func show(_ page: Page?) {
        guard let page else {
            close()
            return
        }
        guard page.id != shown else { return }
        close()
        shown = page.id
        pending = page
        presentPending()
    }

    /// Closes Safari if it is still up and has not started closing itself.
    func close() {
        pending = nil
        shown = nil
        guard let safari else { return }
        self.safari = nil
        if safari.presentingViewController != nil && !safari.isBeingDismissed {
            safari.dismiss(animated: true)
        }
    }

    private func presentPending() {
        guard let page = pending, let window = view.window else { return }
        var top: UIViewController = window.rootViewController ?? self
        while let next = top.presentedViewController {
            top = next
        }
        // A screen on top that is leaving cannot present yet; try again once it has had time to go.
        guard !top.isBeingDismissed else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in self?.presentPending() }
            return
        }
        pending = nil
        let controller = SFSafariViewController(url: page.url)
        controller.dismissButtonStyle = .done
        controller.preferredControlTintColor = .dsInk
        // A sheet, as before: a swipe down closes it, and the screen under it stays as it was.
        controller.modalPresentationStyle = .pageSheet
        controller.delegate = self
        controller.presentationController?.delegate = self
        controller.view.accessibilityIdentifier = SafariSheet.accessibilityIdentifier
        safari = controller
        top.present(controller, animated: true)
    }

    // Done: Safari has closed itself.
    func safariViewControllerDidFinish(_ controller: SFSafariViewController) {
        finished(controller)
    }

    // A swipe down: the system has closed the sheet.
    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        finished(presentationController.presentedViewController)
    }

    private func finished(_ controller: UIViewController) {
        guard controller === safari, let page = shown else { return }
        safari = nil
        shown = nil
        onClose?(page)
    }
}
