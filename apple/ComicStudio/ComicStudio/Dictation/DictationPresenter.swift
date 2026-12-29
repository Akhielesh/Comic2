import SwiftUI
import UIKit

/// Shows the panel over the page, as low as its words allow, so the person still sees where they were.
@MainActor
final class DictationPresenter: NSObject, UIAdaptivePresentationControllerDelegate {
    /// The person swiped the panel away or tapped beside it.
    var onClose: (() -> Void)?
    /// Said over the page once the panel has closed.
    var notice: String?

    private weak var shown: UIViewController?
    private weak var page: UIView?
    private var isAppearing = false
    /// UIKit may refuse to take a screen away while it is still coming up.
    private var closesOnceShown = false
    private var waiting: [CheckedContinuation<Void, Never>] = []

    private static let height: CGFloat = 300
    private static let width: CGFloat = 440

    /// False when nothing can come up over `view` now.
    func show(_ panel: some View, over view: UIView) -> Bool {
        guard shown == nil, let presenter = WebUIPanels.topmostController(over: view) else { return false }
        let host = UIHostingController(rootView: panel)
        host.view.backgroundColor = .dsPaper
        host.modalPresentationStyle = .formSheet
        // On iPad, where it is a card in the middle of the screen.
        let height = min(UIFontMetrics.default.scaledValue(for: Self.height), 640)
        host.preferredContentSize = CGSize(width: Self.width, height: height)
        if let sheet = host.sheetPresentationController {
            sheet.detents = [.custom { context in
                let traits = context.containerTraitCollection
                return min(UIFontMetrics.default.scaledValue(for: Self.height, compatibleWith: traits),
                           context.maximumDetentValue)
            }]
            sheet.prefersGrabberVisible = true
            // On its side an iPhone would give it the whole screen.
            sheet.prefersEdgeAttachedInCompactHeight = true
            sheet.widthFollowsPreferredContentSizeWhenEdgeAttached = true
        }
        host.presentationController?.delegate = self
        shown = host
        page = view
        isAppearing = true
        // A form sheet does not send the page's keyboard away, which would cover the buttons. The page keeps its caret.
        view.endEditing(true)
        // Strong: a take can end before its panel is up, and the panel still has to go.
        presenter.present(host, animated: true) { self.appeared() }
        // UIKit refuses without a word while another screen is on its way. The microphone never opens without the panel.
        return host.presentingViewController != nil
    }

    func close(animated: Bool) {
        guard let shown else { return }
        if isAppearing {
            closesOnceShown = true
            if animated { return }
        } else {
            self.shown = nil
        }
        let notice = notice
        shown.presentingViewController?.dismiss(animated: animated) { [weak page] in
            if let notice, let page { WebUIPanels.showAlert(notice, over: page) {} }
        }
    }

    /// Says `words` with VoiceOver and waits until they are said, so the microphone does not hear them. Without
    /// VoiceOver there is nothing to wait for.
    func announce(_ words: String) async {
        guard UIAccessibility.isVoiceOverRunning else { return }
        if isAppearing { await withCheckedContinuation { waiting.append($0) } }
        // The panel takes VoiceOver's focus first, which would cut the words short.
        try? await Task.sleep(for: .milliseconds(600))
        await FirstAnswer<Void>.wait { said in
            let center = NotificationCenter.default
            let observer = center.addObserver(forName: UIAccessibility.announcementDidFinishNotification, object: nil,
                                              queue: .main) { _ in
                MainActor.assumeIsolated { said.give(()) }
            }
            UIAccessibility.post(notification: .announcement, argument: words)
            Task {
                // VoiceOver may drop an announcement without a word about it.
                try? await Task.sleep(for: .seconds(5))
                said.give(())
                center.removeObserver(observer)
            }
        }
    }

    private func appeared() {
        isAppearing = false
        let waiting = waiting
        self.waiting = []
        for wait in waiting { wait.resume() }
        if closesOnceShown { close(animated: true) }
    }

    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        shown = nil
        onClose?()
    }
}
