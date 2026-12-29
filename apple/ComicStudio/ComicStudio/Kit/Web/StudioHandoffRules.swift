import Foundation

/// The shapes the Studio's sign-in hand-off allows, the same on the web and the server (shared/comicsHandoff.ts,
/// services/pendingSignIn.ts and `acceptHandoffUrl` in services/appBridge.ts).
public enum StudioHandoffRules {
    static func isNonce(_ text: String) -> Bool {
        text.isWhole("[A-Za-z0-9-]{16,64}")
    }

    /// The page a hand-off may come back to: `/`, `/?view=dashboard`, `gallery` or `settings`, or a comic in the
    /// Studio, exactly as written. Nothing given means the home page.
    static func path(_ text: String) -> String? {
        if text.isEmpty { return "/" }
        let uuid = "[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}"
        return text.isWhole("/|/\\?view=(?:dashboard|gallery|settings)|/\\?view=studio&id=" + uuid) ? text : nil
    }

    /// Whether the account's address is the one the Studio will open for `request`: its own sign-in callback, once,
    /// with the nonce it made. Anything else is not handed over.
    public static func accepts(_ url: URL, for request: StudioHandoffRequest) -> Bool {
        guard url.absoluteString.count <= 4_096, WebLink.isComicsSite(url),
              let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              parts.percentEncodedPath == "/auth/callback", parts.fragment == nil else { return false }
        func value(_ name: String) -> String? {
            let found = (parts.queryItems ?? []).filter { $0.name == name }
            return found.count == 1 ? found[0].value : nil
        }
        return value("type") == "magiclink" && value("token_hash")?.isEmpty == false && value("sn") == request.nonce
    }
}
