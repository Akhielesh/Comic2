import Foundation

/// The pages that take a payment or add funds (R91). The studio's navigation rules hand one to Safari only on the United
/// States storefront and cancel it silently anywhere else, as a backstop: without `buyOnWeb` the studio shows no top-up
/// link at all (docs/ios/README.md § 3.1).
public enum BillingHosts {
    /// Stripe's hosted checkout, customer portal and payment links: every page on them takes a payment.
    public static let paymentHosts: Set<String> = ["checkout.stripe.com", "billing.stripe.com", "buy.stripe.com"]

    /// The funding page each AI provider's top-up link opens (`fundsUrl` in shared/providers.ts), by host. That page and
    /// the pages under it count; the provider's other pages (its models, its documentation) stay ordinary links. A root
    /// path ("/") counts only on its own.
    public static let fundingPages: [String: String] = [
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

    /// Whether an HTTP or HTTPS URL is one of those pages. The host is compared without case and without a trailing dot
    /// (`checkout.stripe.com.` is the same host), whatever the port or user name; the path is compared segment by segment
    /// after decoding, without case, with empty and `.` segments dropped and `..` applied, so `//settings/credits/` and
    /// `/Settings/%63redits` are the credits page too.
    public static func contains(_ url: URL) -> Bool {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              let scheme = parts.scheme?.lowercased(), scheme == "https" || scheme == "http",
              let host = parts.host.map(normalizedHost), !host.isEmpty else { return false }
        if paymentHosts.contains(host) { return true }
        guard let funding = fundingPages[host] else { return false }
        let page = pathSegments(funding)
        let path = pathSegments(parts.percentEncodedPath)
        if page.isEmpty { return path.isEmpty }
        return path.count >= page.count && Array(path.prefix(page.count)) == page
    }

    /// A host lower-cased, without one trailing dot.
    static func normalizedHost(_ host: String) -> String {
        let lower = host.lowercased()
        return lower.hasSuffix(".") ? String(lower.dropLast()) : lower
    }

    /// A percent-encoded path as decoded, lower-cased segments: empty and `.` segments dropped, `..` removes the one
    /// before it.
    static func pathSegments(_ percentEncodedPath: String) -> [String] {
        var segments: [String] = []
        for raw in percentEncodedPath.split(separator: "/", omittingEmptySubsequences: true) {
            let segment = (String(raw).removingPercentEncoding ?? String(raw)).lowercased()
            switch segment {
            case "", ".": continue
            case "..": if !segments.isEmpty { segments.removeLast() }
            default: segments.append(segment)
            }
        }
        return segments
    }
}
