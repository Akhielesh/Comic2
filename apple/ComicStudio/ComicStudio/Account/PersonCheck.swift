import Observation
import SwiftUI
import UIKit
import WebKit

/// The check that a person is signing in (docs/ios/README.md § 3.2, EXPERIENCE § 3.4): a DreamStream page in a web view
/// of its own that keeps nothing. It works out of sight; the page asks to be seen only when it needs the person. Each
/// token is good for one attempt, so every attempt gets a new page.
@MainActor
@Observable
final class PersonCheck: NSObject {
    enum State: Equatable {
        case idle, checking, needsPerson, ready, failed
    }

    private(set) var state: State = .idle
    /// The view showing the page, for `PersonCheckArea` to hold.
    private(set) var page: WKWebView?
    @ObservationIgnored private var token: (value: Redacted<String>, since: ContinuousClock.Instant)?
    @ObservationIgnored private var waiting: CheckedContinuation<Redacted<String>, Error>?
    @ObservationIgnored private var patience: Task<Void, Never>?
    @ObservationIgnored private var nextTry: Task<Void, Never>?
    /// How often the page could not load or check since this check began.
    @ObservationIgnored private var misses = 0
    @ObservationIgnored private var isAway = false

    /// Loads the page unless one is already at work.
    func prepare() {
        if state == .idle { load() }
    }

    /// The token for this attempt, waiting for the check to finish. Throws `CancellationError` when the check is
    /// stopped, and `SignInProblem.checkFailed` when it could not run.
    func takeToken() async throws -> Redacted<String> {
        if let token, token.since.duration(to: .now) < .seconds(PersonCheckRules.tokenLasts) {
            self.token = nil
            return token.value
        }
        // A page still at work is waited for; one that is done, spent or failed is replaced.
        if state != .checking && state != .needsPerson { load() }
        waiting?.resume(throwing: CancellationError())
        waiting = nil
        return try await withCheckedThrowingContinuation { waiting = $0 }
    }

    /// Throws the page away and loads a new one, for the next attempt.
    func renew() {
        load()
    }

    /// The sheet closed or another way in was chosen: nothing is sent and nothing is kept.
    func stop() {
        discard()
        state = .idle
        waiting?.resume(throwing: CancellationError())
        waiting = nil
    }

    /// The app went to the background, where the page gets no time and may be ended. None of that is a failure.
    func wentAway() {
        isAway = true
        patience?.cancel()
        nextTry?.cancel()
    }

    /// A page that is still there goes on. One that is gone, or had failed, is loaded again.
    func cameBack() {
        guard isAway else { return }
        isAway = false
        switch state {
        case .checking where page != nil: beginPatience()
        case .checking, .failed: load()
        case .idle, .needsPerson, .ready: break
        }
    }

    private func discard() {
        patience?.cancel()
        patience = nil
        nextTry?.cancel()
        nextTry = nil
        token = nil
        discardPage()
    }

    private func discardPage() {
        if let page {
            page.stopLoading()
            page.navigationDelegate = nil
            page.configuration.userContentController
                .removeScriptMessageHandler(forName: PersonCheckRules.handlerName)
        }
        page = nil
    }

    private func load() {
        discard()
        misses = 0
        state = .checking
        beginPatience()
        loadPage()
    }

    private func beginPatience() {
        patience?.cancel()
        // Time in the background does not count; `cameBack` starts it.
        guard !isAway else { return }
        patience = Task { [weak self] in
            try? await Task.sleep(for: .seconds(Self.longestWait))
            guard !Task.isCancelled, let self, self.state == .checking else { return }
            self.fail()
        }
    }

    private static var longestWait: TimeInterval {
        #if DEBUG && targetEnvironment(simulator)
        // A busy Mac can take nearly all of that time to start the process for a test's page, which answers at once.
        if AccountUITestSeam.personCheckPage != nil { return 3 * PersonCheckRules.longestWait }
        #endif
        return PersonCheckRules.longestWait
    }

    private func loadPage() {
        discardPage()
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configuration.userContentController.add(Listener(self), name: PersonCheckRules.handlerName)
        let view = WKWebView(frame: CGRect(x: 0, y: 0, width: 320, height: 200), configuration: configuration)
        view.navigationDelegate = self
        view.allowsLinkPreview = false
        view.allowsBackForwardNavigationGestures = false
        view.isOpaque = false
        view.backgroundColor = .clear
        view.underPageBackgroundColor = .dsPaper
        page = view
        #if DEBUG && targetEnvironment(simulator)
        if let html = AccountUITestSeam.personCheckPage {
            view.loadHTMLString(html, baseURL: PersonCheckRules.page)
            return
        }
        #endif
        view.load(URLRequest(url: PersonCheckRules.page))
    }

    fileprivate func receive(_ message: WKScriptMessage) {
        guard message.webView === page,
              let result = PersonCheckRules.message(message.body, isMainFrame: message.frameInfo.isMainFrame,
                                                    origin: WebFrameOrigin(message.frameInfo.securityOrigin)) else {
            return
        }
        switch result {
        case .needsPerson:
            guard state == .checking else { return }
            state = .needsPerson
            UIAccessibility.post(notification: .announcement, argument: "One more step: confirm you’re a person.")
        case .token(let token):
            patience?.cancel()
            state = .ready
            if let waiting {
                self.waiting = nil
                waiting.resume(returning: token)
            } else {
                self.token = (token, .now)
            }
        case .expired:
            // It ran out before Sign in was tapped. A new page makes a new one, still out of sight.
            load()
        case .failed:
            miss()
        }
    }

    /// The page did not load, could not check, or was ended by the system. It gets a few quiet tries before anything is
    /// said; one that has given its token is not needed any more.
    private func miss() {
        guard state == .checking || state == .needsPerson else { return }
        discardPage()
        if state == .needsPerson {
            state = .checking
            beginPatience()
        }
        guard !isAway else { return }
        guard let wait = PersonCheckRules.wait(afterMiss: misses) else { return fail() }
        misses += 1
        nextTry = Task { [weak self] in
            try? await Task.sleep(for: .seconds(wait))
            guard !Task.isCancelled, let self else { return }
            self.loadPage()
        }
    }

    private func fail() {
        discard()
        state = .failed
        waiting?.resume(throwing: SignInProblem.checkFailed)
        waiting = nil
    }

    /// The content controller keeps its handlers alive; this one lets the check go with its sheet.
    private final class Listener: NSObject, WKScriptMessageHandler {
        private weak var check: PersonCheck?

        init(_ check: PersonCheck) {
            self.check = check
        }

        func userContentController(_ userContentController: WKUserContentController,
                                   didReceive message: WKScriptMessage) {
            check?.receive(message)
        }
    }
}

extension PersonCheck: WKNavigationDelegate {
    func webView(_ webView: WKWebView,
                 decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = navigationAction.request.url, navigationAction.targetFrame != nil,
              PersonCheckRules.allows(url) else { return .cancel }
        return .allow
    }

    func webView(_ webView: WKWebView,
                 decidePolicyFor navigationResponse: WKNavigationResponse) async -> WKNavigationResponsePolicy {
        if navigationResponse.isForMainFrame, let answer = navigationResponse.response as? HTTPURLResponse,
           answer.statusCode != 200 {
            if webView === page { miss() }
            return .cancel
        }
        return .allow
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if webView === page { miss() }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if webView === page { miss() }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if webView === page { miss() }
    }
}

/// The check's place under the password: no height until the check needs the person, then its page; when the check could
/// not run, one line and another try.
struct PersonCheckArea: View {
    let check: PersonCheck
    @State private var network = NetworkStatus.shared
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// Room for the check's tall form too, which it takes on a narrow phone.
    @ScaledMetric(relativeTo: .body) private var pageHeight: CGFloat = 300
    @AccessibilityFocusState private var isFocused: Bool

    static let failedLine = "Couldn’t check that you’re a person."

    private var isRevealed: Bool { check.state == .needsPerson }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let page = check.page {
                PersonCheckPage(webView: page)
                    // The page keeps its size out of sight, so it runs the same whether or not it is shown.
                    .frame(height: min(pageHeight, 420))
                    .frame(height: isRevealed ? min(pageHeight, 420) : 0, alignment: .top)
                    .clipped()
                    .accessibilityElement(children: .contain)
                    .accessibilityLabel("Verification")
                    .accessibilityHint("Checks that you’re a person.")
                    .accessibilityIdentifier("signIn.check")
                    .accessibilityFocused($isFocused)
                    .accessibilityHidden(!isRevealed)
                    .allowsHitTesting(isRevealed)
            }
            // Offline, the sheet says that and nothing else; the check starts again with the connection.
            if check.state == .failed && !network.isOffline {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text(Self.failedLine)
                        .foregroundStyle(DSColor.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    Button { check.renew() } label: {
                        Text("Try again")
                            .underline()
                            .foregroundStyle(DSColor.ink)
                            .frame(minWidth: 44, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("signIn.check.retry")
                }
                .font(.subheadline)
            }
        }
        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: isRevealed)
        .onChange(of: isRevealed) { _, revealed in
            if revealed { isFocused = true }
        }
    }
}

/// Holds the check's web view, which stays with `PersonCheck` when the sheet draws itself again.
private struct PersonCheckPage: UIViewRepresentable {
    let webView: WKWebView

    func makeUIView(context: Context) -> UIView {
        UIView()
    }

    func updateUIView(_ container: UIView, context: Context) {
        guard webView.superview !== container else { return }
        for old in container.subviews { old.removeFromSuperview() }
        webView.frame = container.bounds
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        container.addSubview(webView)
    }
}
