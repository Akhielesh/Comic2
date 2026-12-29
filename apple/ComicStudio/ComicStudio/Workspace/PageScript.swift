import WebKit

extension WKWebView {
    /// Runs `body` as an async function in the page's main frame and gives what it returned.
    ///
    /// The same as WebKit's own `callAsyncJavaScript(_:arguments:in:contentWorld:)`, by way of the method under it. That
    /// one is in WebKit's Swift library, which an app for iOS 17 looks for in a place where the iOS 18.4 and 18.5
    /// simulators do not have it, and the app then ends before its first line runs (WebKit bug 293831). The lint check
    /// keeps the calls of that library out of the app.
    func runScript(_ body: String, arguments: [String: Any] = [:], in world: WKContentWorld) async throws -> Any? {
        try await __callAsyncJavaScript(body, arguments: arguments, inFrame: nil, in: world)
    }
}
