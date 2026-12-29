import os
import UIKit

/// A page's `alert`, `confirm` and `prompt` as native alerts (R77; app-map bugs 3 and 4). Each is presented from the
/// topmost controller presented in the web view's window, so a page inside a sheet or a full-screen cover gets its answer
/// too; before, `confirm` answered Cancel whenever anything at all was presented, and `alert` and `prompt` were dropped.
/// The page's own words are the alert's title; the buttons are OK and Cancel, as the page expects.
///
/// WebKit requires each completion handler to be called exactly once. A panel that cannot be shown (no window, or the
/// top of the window is already an alert) answers at once as Cancel would; one that closes without a choice (its
/// presenter went away) answers the same way when it is released (`WebPanelReply`).
@MainActor
enum WebUIPanels {
    static func showAlert(_ message: String, over view: UIView,
                          completion: @escaping @MainActor @Sendable () -> Void) {
        let reply = WebPanelReply<Void>(fallback: ()) { _ in completion() }
        let alert = UIAlertController(title: message, message: nil, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in reply.send(()) })
        present(alert, over: view, reply: reply)
    }

    static func showConfirm(_ message: String, over view: UIView,
                            completion: @escaping @MainActor @Sendable (Bool) -> Void) {
        let reply = WebPanelReply(fallback: false, reply: completion)
        let alert = UIAlertController(title: message, message: nil, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in reply.send(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in reply.send(true) })
        present(alert, over: view, reply: reply)
    }

    static func showPrompt(_ prompt: String, defaultText: String?, over view: UIView,
                           completion: @escaping @MainActor @Sendable (String?) -> Void) {
        let reply = WebPanelReply<String?>(fallback: nil, reply: completion)
        let alert = UIAlertController(title: prompt, message: nil, preferredStyle: .alert)
        alert.addTextField { field in
            field.text = defaultText
            field.clearButtonMode = .whileEditing
        }
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in reply.send(nil) })
        // Weak: the alert holds this action, so a strong reference would keep the alert alive for ever.
        alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak alert] _ in
            reply.send(alert?.textFields?.first?.text ?? "")
        })
        present(alert, over: view, reply: reply)
    }

    /// Words of the app's own over the page, until the person has closed them. `shown` gets the alert, to close it early.
    static func tell(_ title: String, message: String?, over view: UIView,
                     shown: (UIAlertController) -> Void) async {
        guard let presenter = topmostController(over: view) else { return }
        await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
            let reply = WebPanelReply<Void>(fallback: ()) { _ in continuation.resume() }
            let alert = UIAlertController(title: title, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in reply.send(()) })
            shown(alert)
            presenter.present(alert, animated: true)
        }
    }

    /// Presents `alert` from the top of `view`'s window, or answers with the fallback when nothing can present it.
    private static func present<Value: Sendable>(_ alert: UIAlertController, over view: UIView,
                                                 reply: WebPanelReply<Value>) {
        guard let presenter = topmostController(over: view) else {
            reply.sendFallback()
            return
        }
        #if DEBUG && targetEnvironment(simulator)
        // For a UI test that waits for the alert: whether the page has asked yet.
        Logger(subsystem: "ai.dreamstreamstudio.comicstudio", category: "StudioPanel")
            .notice("The page asked; presenting from \(String(describing: type(of: presenter)), privacy: .public)")
        #endif
        presenter.present(alert, animated: true)
    }

    /// The controller at the top of the window's presentation chain, skipping one on its way out. Nil when the view is
    /// in no window, or when the top is already an alert (UIKit presents nothing over an alert).
    static func topmostController(over view: UIView) -> UIViewController? {
        guard var top = view.window?.rootViewController else { return nil }
        while let next = top.presentedViewController, !next.isBeingDismissed {
            top = next
        }
        return top is UIAlertController ? nil : top
    }

    /// Whether nothing is over the screen `view` is on, nor on its way there or away.
    static func isUncovered(_ view: UIView) -> Bool {
        guard let top = topmostController(over: view) else { return false }
        return top.presentedViewController == nil && !top.isBeingPresented && view.isDescendant(of: top.view)
    }
}

/// Holds one panel's completion handler and calls it exactly once: with the person's answer, or with `fallback` when
/// the panel could not be shown or is released unanswered. The alert's actions hold the only references, so when UIKit
/// releases an alert that closed without a tap (its presenter was dismissed), `deinit` answers for it.
@MainActor
final class WebPanelReply<Value: Sendable> {
    private var reply: (@MainActor @Sendable (Value) -> Void)?
    private let fallback: Value

    init(fallback: Value, reply: @escaping @MainActor @Sendable (Value) -> Void) {
        self.fallback = fallback
        self.reply = reply
    }

    func send(_ value: Value) {
        guard let reply else { return }
        self.reply = nil
        reply(value)
    }

    func sendFallback() {
        send(fallback)
    }

    deinit {
        guard let reply else { return }
        let fallback = fallback
        Task { @MainActor in reply(fallback) }
    }
}
