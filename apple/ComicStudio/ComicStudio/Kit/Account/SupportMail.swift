import Foundation

/// The emails that Account starts. The person reads and sends them from their own mail app; the app fills in only what
/// says which build of it they have.
public enum SupportMail {
    public static let address = "support@dreamstreamstudio.ai"

    public static let contact = link(subject: nil, body: nil)

    public static func problem(appVersion: String, system: String) -> URL {
        link(subject: "A problem in the app", body: "\n\nDreamStream \(appVersion)\n\(system)")
    }

    /// For an account that the app cannot delete yet. Support has to know which one it is, and the mail may come from
    /// another address.
    public static func deletion(of email: String?) -> URL {
        let account = email.map { "Please delete my DreamStream account. I sign in with \($0)." }
        return link(subject: "Delete my account", body: account ?? "Please delete my DreamStream account. I sign in with ")
    }

    private static func link(subject: String?, body: String?) -> URL {
        var parts = URLComponents()
        parts.scheme = "mailto"
        parts.path = address
        let fields = [("subject", subject), ("body", body?.replacingOccurrences(of: "\n", with: "\r\n"))]
        let items = fields.compactMap { name, value in value.map { URLQueryItem(name: name, value: $0) } }
        if !items.isEmpty {
            parts.queryItems = items
            // It is left as it is, and some mail apps read it as a space: an address would arrive as another one.
            parts.percentEncodedQuery = parts.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        }
        guard let url = parts.url else { preconditionFailure("The support address is a valid mail link.") }
        return url
    }
}
