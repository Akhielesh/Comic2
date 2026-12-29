import Foundation

/// The page that checks a person is signing in (docs/ios/README.md § 3.2): where it is, where it may go, and what it
/// may say to the app.
public enum PersonCheckRules {
    public static let handlerName = "dsTurnstile"
    public static let action = "native_signin"
    public static let page = URL(string: "https://comics.dreamstreamstudio.ai/turnstile-native.html?action=native_signin")!

    /// How long a check that shows nothing may take, its quiet tries included, before it counts as failed.
    public static let longestWait: TimeInterval = 25
    /// A token works for five minutes. An older one, from before a trip to another app, would only be refused.
    public static let tokenLasts: TimeInterval = 240

    /// EXPERIENCE gate B3: a page that could not load or check is loaded again quietly, after 1, 2 and 4 seconds, as the
    /// site may be waking or the connection just gone. Nil once it is time to say so.
    public static func wait(afterMiss misses: Int) -> TimeInterval? {
        misses < 3 ? QuietRetry.delay(beforeRetry: misses, retryAfter: nil) : nil
    }

    public enum Message: Sendable, Equatable {
        /// Good for one attempt.
        case token(Redacted<String>)
        /// The token was not used in time: load the page again.
        case expired
        /// The check itself could not run: offer another try.
        case failed
        /// The check needs the person: show it.
        case needsPerson
    }

    /// Everything the page and the check's own frames load. Anything else is refused.
    public static func allows(_ url: URL) -> Bool {
        if ["about:blank", "about:srcdoc"].contains(url.absoluteString) { return true }
        guard url.scheme?.lowercased() == "https", url.port == nil || url.port == 443,
              url.user == nil, url.password == nil else { return false }
        return [DreamStreamHosts.comicsHost, "challenges.cloudflare.com"].contains(url.host?.lowercased() ?? "")
    }

    /// Reads one message; nil for one that is not from the page itself or not in its agreed shape.
    public static func message(_ body: Any, isMainFrame: Bool, origin: WebFrameOrigin) -> Message? {
        guard isMainFrame, origin.isFirstParty, let fields = body as? [String: Any],
              (fields["v"] as? NSNumber)?.intValue == 1, fields["t"] as? String == "turnstile",
              fields["action"] as? String == action else { return nil }
        if let token = fields["token"] as? String {
            return token.isEmpty || token.count > 4096 ? nil : .token(Redacted(token))
        }
        switch fields["error"] as? String {
        case "expired": return .expired
        case "failed": return .failed
        default: return fields["state"] as? String == "interactive" ? .needsPerson : nil
        }
    }
}
