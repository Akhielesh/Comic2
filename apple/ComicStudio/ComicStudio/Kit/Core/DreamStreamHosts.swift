import Foundation

/// Where the app talks to: the API in front of the backend container, the comics host that serves the Studio and the
/// public reader, and the scheme the Google sign-in sheet returns to (docs/ios/README.md § 2).
public enum DreamStreamHosts {
    public static let apiHost = "dreamstreamstudio.ai"
    /// `https://dreamstreamstudio.ai/api`, a Cloudflare Worker in front of a container that sleeps when idle.
    public static let api = URL(string: "https://dreamstreamstudio.ai/api")!
    public static let comicsHost = "comics.dreamstreamstudio.ai"
    public static let comics = URL(string: "https://comics.dreamstreamstudio.ai/")!
    /// The bundle identifier, used only as `ASWebAuthenticationSession`'s callback scheme. It is never registered in
    /// `CFBundleURLTypes` (D16).
    public static let appCallbackScheme = "ai.dreamstreamstudio.comicstudio"

    /// An API URL such as `apiURL("comic/public/discover", query: [URLQueryItem(name: "q", value: "a+b")])`.
    /// Each path segment and every query name and value is percent-encoded with only RFC 3986's unreserved characters
    /// left as they are, so a `+`, `&` or `/` inside a value can never change the request; empty, `.` and `..` segments
    /// are dropped, so a path can never leave `/api/`.
    public static func apiURL(_ path: String, query: [URLQueryItem] = []) -> URL {
        let segments: [Substring] = path.split(separator: "/", omittingEmptySubsequences: true)
            .filter { $0 != "." && $0 != ".." }
        var parts = URLComponents()
        parts.scheme = "https"
        parts.host = apiHost
        parts.percentEncodedPath = segments.reduce(into: "/api") { path, segment in path += "/" + encode(String(segment)) }
        if !query.isEmpty {
            parts.percentEncodedQuery = query.map { item -> String in
                guard let value = item.value else { return encode(item.name) }
                return "\(encode(item.name))=\(encode(value))"
            }.joined(separator: "&")
        }
        guard let url = parts.url else { preconditionFailure("A percent-encoded API URL is always valid.") }
        return url
    }

    private static let unreserved = CharacterSet(
        charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"
    )

    private static func encode(_ text: String) -> String {
        text.addingPercentEncoding(withAllowedCharacters: unreserved) ?? ""
    }
}

/// Public client configuration also shipped in functions/_shared/supabaseRpc.ts: the Supabase origin and the anonymous
/// key that every public reader of the catalog uses. It grants nothing beyond what row-level security allows anyone.
public enum ComicCatalogAPI {
    public static let origin = URL(string: "https://bdjfmxfmhqhzvgrhbbzm.supabase.co")!
    public static let anonymousKey = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJkamZteGZtaHFoenZncmhiYnptIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzA0MTMzNjgsImV4cCI6MjA4NTk4OTM2OH0.Pvv2PXaWtRt6_o5JIyis7ZZycRRDnxOce-3gciBP5Pk"
}
