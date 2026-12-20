import Foundation

/// Where a URL a web view meets points, read once with the comics site's rules (R77), so `StudioNavigationPolicy`
/// compares kinds rather than strings. Holds a URL that may be a read capability (`/c/<slug>`, `/share/<token>`): never
/// log one (D16).
public struct WebLink: Sendable, Equatable {
    public enum Kind: Sendable, Equatable {
        /// The comics site itself (HTTPS, the default port, no user name or password): the Studio, its dashboard, the
        /// sign-in callback, any path but the two below.
        case comicsPage
        /// A comic's public reader on the comics site: `/c/<slug>` and anything under it.
        case publishedComic
        /// A read-only share link on the comics site: `/share/<token>`.
        case sharedComic
        /// Cloudflare Turnstile's challenge frames (`https://challenges.cloudflare.com`).
        case turnstile
        /// Google's account pages. Google sign-in never runs in the app's web views or in a browser sheet: the native
        /// sign-in sheet owns it (docs/ios/README.md § 3.2), and a web view would strand the studio's sign-in verifier.
        case googleAccounts
        /// A page that takes a payment or adds funds (`BillingHosts`).
        case billing
        /// Any other HTTP or HTTPS page.
        case otherWeb
        /// `mailto:` (a governed person's "Ask for a top-up").
        case mail
        /// `tel:`
        case phone
        /// `sms:`
        case textMessage
        /// `about:blank` and `about:srcdoc`, which frames start as.
        case blankFrame
        /// `blob:` and `data:`, the studio's own downloads (they arrive in P3b).
        case inlineData
        /// Anything else: `javascript:`, `file:`, other apps' schemes, a web URL without a host.
        case unsupported
    }

    public let url: URL
    public let kind: Kind
    /// For a published comic: whether the path is exactly the reader route the app's link parser accepts
    /// (`PublishedComicLink`): `/c/` and 17 letters or digits, then at most one segment of 1 to 80 lower-case letters,
    /// digits or hyphens (`/embed`), then an optional slash.
    public let isReaderRoute: Bool

    public init(_ url: URL) {
        self.url = url
        let parts = URLComponents(url: url, resolvingAgainstBaseURL: false)
        let scheme = parts?.scheme?.lowercased() ?? ""
        switch scheme {
        case "https", "http":
            (kind, isReaderRoute) = Self.webKind(parts, scheme: scheme, url: url)
        case "mailto":
            (kind, isReaderRoute) = (.mail, false)
        case "tel":
            (kind, isReaderRoute) = (.phone, false)
        case "sms":
            (kind, isReaderRoute) = (.textMessage, false)
        case "about":
            let rest = url.absoluteString.dropFirst("about:".count)
            let page = rest.prefix { $0 != "?" && $0 != "#" }.lowercased()
            (kind, isReaderRoute) = (page == "blank" || page == "srcdoc" ? .blankFrame : .unsupported, false)
        case "blob", "data":
            (kind, isReaderRoute) = (.inlineData, false)
        default:
            (kind, isReaderRoute) = (.unsupported, false)
        }
    }

    /// Whether a URL is on the comics site itself: HTTPS, exactly the comics host, the default port, no user name or
    /// password. A host with a trailing dot or another port is another origin to WebKit, so it is not first-party.
    public static func isComicsSite(_ url: URL) -> Bool {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return false }
        return isComicsSite(parts)
    }

    private static func isComicsSite(_ parts: URLComponents) -> Bool {
        parts.scheme?.lowercased() == "https" && parts.host?.lowercased() == DreamStreamHosts.comicsHost &&
            parts.user == nil && parts.password == nil && (parts.port == nil || parts.port == 443)
    }

    /// The main site's pages the Studio opens by script (`location.replace`, `location.assign`) rather than with a link,
    /// as path and query exactly as the web writes them: the model catalog and Ventures, which the comics host hands to
    /// the main site (`offHostUrlForView` in components/comicshost/hostRouting.ts), and the FAQ behind the reader's FAQs
    /// button (`mainFrontPageUrl('#home-faq')` in App.tsx).
    public static let mainSitePagesOpenedByScript: Set<String> = ["/models", "/?view=ventures", "/?home=1"]

    /// Whether a URL is one of `mainSitePagesOpenedByScript`: HTTPS on exactly the main site's host, the default port,
    /// no user name or password, and that path and query as written. The fragment is not compared (`#home-faq`).
    public static func isMainSitePageOpenedByScript(_ url: URL) -> Bool {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              parts.scheme?.lowercased() == "https", parts.host?.lowercased() == mainSiteHost,
              parts.user == nil, parts.password == nil, parts.port == nil || parts.port == 443 else { return false }
        let query = parts.percentEncodedQuery.map { "?" + $0 } ?? ""
        return mainSitePagesOpenedByScript.contains(parts.percentEncodedPath + query)
    }

    /// The main site, `https://dreamstreamstudio.ai` (`MAIN_ORIGIN` in services/productHost.ts).
    private static let mainSiteHost = "dreamstreamstudio.ai"

    private static func webKind(_ parts: URLComponents?, scheme: String, url: URL) -> (Kind, Bool) {
        guard let parts, let rawHost = parts.host, !rawHost.isEmpty else { return (.unsupported, false) }
        if isComicsSite(parts) {
            let segments = BillingHosts.pathSegments(parts.percentEncodedPath)
            guard segments.count >= 2 else { return (.comicsPage, false) }
            switch segments[0] {
            case "c": return (.publishedComic, isReaderRoute(parts.percentEncodedPath))
            case "share": return (.sharedComic, false)
            default: return (.comicsPage, false)
            }
        }
        let host = BillingHosts.normalizedHost(rawHost)
        if scheme == "https" && host == "challenges.cloudflare.com" && parts.user == nil && parts.password == nil &&
            (parts.port == nil || parts.port == 443) {
            return (.turnstile, false)
        }
        if host == "accounts.google.com" { return (.googleAccounts, false) }
        if BillingHosts.contains(url) { return (.billing, false) }
        return (.otherWeb, false)
    }

    /// `^/c/[A-Za-z0-9]{17}(?:/[a-z0-9-]{1,80})?/?$`, the pattern `PublishedComicLink` uses, without a regular
    /// expression so it reads the same on every platform.
    private static func isReaderRoute(_ path: String) -> Bool {
        guard path.hasPrefix("/c/") else { return false }
        let rest = Array(path.utf8.dropFirst(3))
        guard rest.count >= 17, rest.prefix(17).allSatisfy(isASCIILetterOrDigit) else { return false }
        var tail = rest.dropFirst(17)
        if tail.last == UInt8(ascii: "/") { tail = tail.dropLast() }
        if tail.isEmpty { return true }
        guard tail.first == UInt8(ascii: "/") else { return false }
        let segment = tail.dropFirst()
        return (1...80).contains(segment.count) && segment.allSatisfy { byte in
            (UInt8(ascii: "a")...UInt8(ascii: "z")).contains(byte) || (UInt8(ascii: "0")...UInt8(ascii: "9")).contains(byte) ||
                byte == UInt8(ascii: "-")
        }
    }

    private static func isASCIILetterOrDigit(_ byte: UInt8) -> Bool {
        (UInt8(ascii: "a")...UInt8(ascii: "z")).contains(byte) || (UInt8(ascii: "A")...UInt8(ascii: "Z")).contains(byte) ||
            (UInt8(ascii: "0")...UInt8(ascii: "9")).contains(byte)
    }
}
