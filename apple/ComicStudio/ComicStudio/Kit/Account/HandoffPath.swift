import Foundation

/// The Studio pages a hand-off may open, written exactly as the server's own list has them
/// (`shared/comicsHandoff.ts`). Anything else opens the Studio's home.
public enum HandoffPath {
    public static let home = "/"
    public static let settings = "/?view=settings"

    public static func allowed(_ path: String) -> String {
        if [home, settings, "/?view=dashboard", "/?view=gallery"].contains(path) { return path }
        let prefix = "/?view=studio&id="
        guard path.hasPrefix(prefix) else { return home }
        let id = String(path.dropFirst(prefix.count))
        return isComicID(id) ? path : home
    }

    /// 36 characters of a UUID.
    public static func isComicID(_ text: String) -> Bool {
        text.count == 36 && UUID(uuidString: text) != nil
    }

    /// The sign-in address the server answered with, if it is one: HTTPS, the comics site's own callback, and the
    /// nonce this Studio page made.
    public static func signInURL(_ text: String, nonce: String) -> URL? {
        guard let parts = URLComponents(string: text), let url = parts.url,
              parts.scheme == "https", parts.host == DreamStreamHosts.comicsHost, parts.port == nil,
              parts.user == nil, parts.password == nil, parts.path == "/auth/callback",
              let items = parts.queryItems,
              items.contains(where: { $0.name == "token_hash" && $0.value?.isEmpty == false }),
              items.filter({ $0.name == "sn" }).map(\.value) == [nonce] else { return nil }
        return url
    }
}
