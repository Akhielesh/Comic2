import Foundation

/// The emails that Help starts. The person reads and sends them from their own mail app; the app fills in only what
/// says which build of it they have.
public enum SupportMail {
    public static let address = "support@dreamstreamstudio.ai"

    public static let contact = link(subject: nil, body: nil)

    public static func problem(appVersion: String, system: String) -> URL {
        link(subject: "A problem in the app", body: "\n\nDreamStream \(appVersion)\n\(system)")
    }

    private static func link(subject: String?, body: String?) -> URL {
        var parts = URLComponents()
        parts.scheme = "mailto"
        parts.path = address
        let fields = [("subject", subject), ("body", body?.replacingOccurrences(of: "\n", with: "\r\n"))]
        let items = fields.compactMap { name, value in value.map { URLQueryItem(name: name, value: $0) } }
        if !items.isEmpty { parts.queryItems = items }
        guard let url = parts.url else { preconditionFailure("The support address is a valid mail link.") }
        return url
    }
}
