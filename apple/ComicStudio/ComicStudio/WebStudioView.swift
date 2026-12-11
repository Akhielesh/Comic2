import StoreKit
import SwiftUI
import WebKit

enum WebStudioDestination {
    case studio, myComics, publication(URL)

    var url: URL? {
        switch self {
        case .studio: return URL(string: "https://comics.dreamstreamstudio.ai/")
        case .myComics: return URL(string: "https://comics.dreamstreamstudio.ai/?view=dashboard")
        case .publication(let webURL): return PublishedComicLink(webURL.absoluteString)?.url
        }
    }

    var title: String {
        switch self {
        case .studio: return "Studio"
        case .myComics: return "My comics"
        case .publication: return "Comic reader"
        }
    }
}

@MainActor
struct WebStudioView: View {
    @StateObject private var session: StudioBrowser
    @Environment(\.openURL) private var openURL

    init(destination: WebStudioDestination = .studio) {
        _session = StateObject(wrappedValue: StudioBrowser(destination: destination))
    }

    var body: some View {
        ZStack(alignment: .top) {
            StudioWebContent(session: session)
            if let failure = session.loadError {
                ContentUnavailableView {
                    Label("\(session.destination.title) couldn’t load", systemImage: "exclamationmark.circle")
                } description: {
                    Text(failure)
                } actions: {
                    if session.destination.url != nil {
                        Button("Try again") { session.retry() }
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(.background)
            } else if session.loading {
                ProgressView()
                    .padding(8)
                    .background(.regularMaterial, in: Capsule())
                    .accessibilityLabel("Loading \(session.destination.title)")
            }
        }
        .alert(item: $session.notice) { notice in
            if let url = notice.url {
                return Alert(title: Text(notice.title), message: Text(notice.message),
                             primaryButton: .default(Text("Open in browser")) { openURL(url) },
                             secondaryButton: .cancel())
            }
            return Alert(title: Text(notice.title), message: Text(notice.message), dismissButton: .default(Text("OK")))
        }
    }
}

@MainActor
private struct StudioWebContent: UIViewRepresentable {
    let session: StudioBrowser

    func makeUIView(context: Context) -> WKWebView {
        let view = session.webView
        if view.url == nil && !view.isLoading, let url = session.destination.url { view.load(URLRequest(url: url)) }
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}
}

private struct StudioNotice: Identifiable {
    let id = UUID()
    var title: String
    var message: String
    var url: URL?
}

@MainActor
private final class StudioBrowser: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate {
    static let host = "comics.dreamstreamstudio.ai"
    static let signIn = URL(string: "https://comics.dreamstreamstudio.ai/?view=auth")!
    let destination: WebStudioDestination
    @Published var loading = true
    @Published var loadError: String?
    @Published var notice: StudioNotice?

    lazy var webView: WKWebView = {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        configuration.allowsInlineMediaPlayback = true
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = self
        view.uiDelegate = self
        view.allowsBackForwardNavigationGestures = true
        return view
    }()

    init(destination: WebStudioDestination) {
        self.destination = destination
        super.init()
        if destination.url == nil {
            loading = false
            loadError = "This link does not identify a published DreamStream comic."
        }
    }

    func retry() {
        guard let url = destination.url else { return }
        loadError = nil
        loading = true
        if webView.url != nil { webView.reload() }
        else { webView.load(URLRequest(url: url)) }
    }

    private func httpsHost(_ url: URL) -> String? {
        guard url.scheme?.lowercased() == "https", url.user == nil, url.password == nil,
              url.port == nil || url.port == 443 else { return nil }
        return url.host?.lowercased()
    }

    // Exact funding destinations emitted by shared/providers.ts. Other pages
    // on a provider host, including model documentation, remain ordinary links.
    private let fundingPaths = [
        "openrouter.ai": "/settings/credits",
        "platform.openai.com": "/settings/organization/billing",
        "console.anthropic.com": "/settings/billing",
        "aistudio.google.com": "/app/plan_information",
        "platform.deepseek.com": "/top_up",
        "z.ai": "/manage-apikey/apikey-list",
        "platform.minimax.io": "/user-center/payment",
        "console.cloud.tencent.com": "/expense/recharge",
        "console.x.ai": "/"
    ]

    private func isBilling(_ url: URL, host: String) -> Bool {
        if ["checkout.stripe.com", "billing.stripe.com", "buy.stripe.com"].contains(host) { return true }
        guard let funding = fundingPaths[host] else { return false }
        let path = url.path.isEmpty ? "/" : url.standardized.path.lowercased()
        return path == funding || path.hasPrefix(funding + "/")
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url else { return .cancel }
        let host = httpsHost(url)
        if action.targetFrame?.isMainFrame == false {
            if host == Self.host || host == "challenges.cloudflare.com" ||
                ["about:blank", "about:srcdoc"].contains(url.absoluteString) { return .allow }
            return .cancel
        }
        if host == Self.host {
            if action.targetFrame == nil {
                if action.sourceFrame.isMainFrame { webView.load(action.request) }
                return .cancel
            }
            return .allow
        }

        // Only the Studio main document can offer a handoff. Never forward an
        // iframe navigation, non-HTTPS scheme, or a popup directly to another app.
        guard let host, action.sourceFrame.isMainFrame,
              action.sourceFrame.securityOrigin.host.lowercased() == Self.host else { return .cancel }
        if host == "accounts.google.com", url.path == "/o/oauth2/v2/auth" {
            // The web login keeps its verifier in sessionStorage. Giving the OAuth
            // URL to another browser strands the verifier in the original tab.
            // Restart the website's existing sign-in in either browser instead.
            notice = StudioNotice(title: "Sign in to Studio",
                                  message: "Use email and password in this tab. To use Google, start a separate Studio session in your browser.",
                                  url: Self.signIn)
            webView.load(URLRequest(url: Self.signIn))
            return .cancel
        }
        if isBilling(url, host: host) {
            guard await Storefront.current?.countryCode == "USA" else {
                notice = StudioNotice(title: "Billing unavailable",
                                      message: "This billing link is available in the United States App Store storefront.")
                return .cancel
            }
            notice = StudioNotice(title: "Open \(host)?",
                                  message: "You’ll leave Studio to continue on this provider’s website.", url: url)
            return .cancel
        }
        if action.navigationType == .linkActivated {
            notice = StudioNotice(title: "Open \(host)?", message: "This link opens in your browser.", url: url)
        } else if ["dreamstreamstudio.ai", "www.dreamstreamstudio.ai"].contains(host) &&
                    (url.path == "/models" || url.absoluteString == "https://dreamstreamstudio.ai/?view=ventures") {
            // The comics host uses location.replace for these two product links.
            notice = StudioNotice(title: "Open DreamStream?", message: "This product opens in your browser.", url: url)
        }
        return .cancel
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse) async -> WKNavigationResponsePolicy {
        guard !response.isForMainFrame || response.response.url.flatMap(httpsHost) == Self.host else { return .cancel }
        if response.isForMainFrame, let status = (response.response as? HTTPURLResponse)?.statusCode,
           status >= 400 {
            loading = false
            loadError = "The server returned HTTP \(status)."
            return .cancel
        }
        return .allow
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        loading = true
        loadError = nil
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loading = false
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        recordFailure(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        recordFailure(error)
    }

    private func recordFailure(_ error: Error) {
        let underlying = error as NSError
        if underlying.domain == NSURLErrorDomain && underlying.code == NSURLErrorCancelled { return }
        // WebKit also reports an intentional policy cancellation as error 102.
        if underlying.domain == "WebKitErrorDomain" && underlying.code == 102 { return }
        loading = false
        loadError = underlying.localizedDescription
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        loading = false
        loadError = "\(destination.title) was interrupted. Reload to resume."
    }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType) async -> WKPermissionDecision {
        if case .publication = destination { return .deny }
        guard frame.isMainFrame, origin.protocol == "https", origin.host.lowercased() == Self.host,
              origin.port == 0 || origin.port == 443 else { return .deny }
        return .prompt
    }

    // The shipped web editor uses window.confirm for destructive choices.
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable (Bool) -> Void) {
        guard frame.isMainFrame, frame.securityOrigin.host.lowercased() == Self.host,
              let presenter = webView.window?.rootViewController, presenter.presentedViewController == nil else {
            completionHandler(false)
            return
        }
        let alert = UIAlertController(title: "Comic Studio", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "Confirm", style: .default) { _ in completionHandler(true) })
        presenter.present(alert, animated: true)
    }
}
