import UIKit
import WebKit

/// The Studio page's side door into the app: `window.webkit.messageHandlers.dsBridge` (docs/ios/README.md § 3). Reads and
/// checks each message with the bridge kit, lets the session do the work, and answers every request exactly once, also
/// when its page is gone or the workspace closed before the work was done (then `cancelled`).
@MainActor
final class StudioBridge: NSObject, WKScriptMessageHandlerWithReply {
    /// The name the web Studio looks for (`APP_BRIDGE_HANDLER` in services/appHost.ts).
    private static let name = "dsBridge"

    weak var session: StudioSession?
    private let header = StudioHeaderWatcher()
    private var requests = StudioBridgeRequests()
    private var waiting: [String: Waiting] = [:]
    private struct Waiting {
        let action: StudioBridgeAction
        let continuation: CheckedContinuation<StudioBridgeAnswer, Never>
    }

    /// Counts the pages, so late work for one page never answers a request of the next that has the same id.
    private var page = 0

    func attach(to controller: WKUserContentController) {
        controller.addScriptMessageHandler(self, contentWorld: .page, name: Self.name)
        header.onChange = { [weak self] isShown in self?.session?.studioHeader(isShown: isShown) }
        header.attach(to: controller)
    }

    /// Another page took over, or none is there any more.
    func pageChanged() {
        cancel { _ in true }
        page += 1
        requests = StudioBridgeRequests()
    }

    func workspaceClosed() {
        cancel { !$0.outlivesWorkspace }
    }

    private func cancel(_ ends: (StudioBridgeAction) -> Bool) {
        for (key, request) in waiting where ends(request.action) {
            waiting[key] = nil
            request.continuation.resume(returning: .cancelled)
        }
    }

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) async -> (Any?, String?) {
        let frame = message.frameInfo
        guard StudioBridgeTrust.accepts(frameIsMain: frame.isMainFrame, origin: WebFrameOrigin(frame.securityOrigin),
                                        page: message.webView?.url) else { return (nil, "unavailable") }
        switch StudioBridgeInbox(body: message.body) {
        case .unreadable:
            return (nil, "unavailable")
        case .refused(let id):
            return (StudioBridgeAnswer.unavailable.wire(id: id), nil)
        case .request(let id, let request):
            guard let session, requests.begin(id) else { return (StudioBridgeAnswer.cancelled.wire(id: id), nil) }
            let key = "\(page)/\(id)"
            let answer = await withCheckedContinuation { continuation in
                waiting[key] = Waiting(action: request.action, continuation: continuation)
                Task {
                    let answer = await session.answer(request)
                    self.waiting.removeValue(forKey: key)?.continuation.resume(returning: answer)
                }
            }
            if key.hasPrefix("\(page)/") { requests.end(id) }
            return (answer.wire(id: id), nil)
        }
    }
}

/// Knows when the Studio shows a header of its own, whose first button sits where the native Close floats. It runs apart
/// from the page's scripts and only looks. When the Studio's markup changes and it finds none, Close simply stays.
@MainActor
private final class StudioHeaderWatcher: NSObject, WKScriptMessageHandler {
    private static let name = "studioHeader"
    private static let script = """
        (() => {
          let last = null, queued = false;
          const look = () => {
            queued = false;
            const shown = document.querySelector('header[data-header]') !== null;
            if (shown === last) return;
            last = shown;
            window.webkit.messageHandlers.\(name).postMessage(shown);
          };
          new MutationObserver(() => {
            if (!queued) { queued = true; setTimeout(look, 50); }
          }).observe(document.documentElement, { childList: true, subtree: true });
          look();
        })();
        """

    var onChange: ((Bool) -> Void)?

    func attach(to controller: WKUserContentController) {
        controller.add(self, contentWorld: .defaultClient, name: Self.name)
        controller.addUserScript(WKUserScript(source: Self.script, injectionTime: .atDocumentEnd,
                                              forMainFrameOnly: true, in: .defaultClient))
    }

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let isShown = message.body as? Bool else { return }
        onChange?(isShown)
    }
}
