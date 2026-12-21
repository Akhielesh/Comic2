import Foundation

/// The presented screens that come back after the system ends the app in the background (R27, M1 plan § 3.3): the
/// studio workspace and the native reader. Sheets, Account, the sign-in sheet and gates start closed again; a password,
/// token or single-use link is never kept (D16), which is why a reader route holds only a public comic link.
public enum PresentationRoute: Hashable, Sendable {
    /// The studio workspace on the studio's own start. (A comic and its step join when the workspace opens comics.)
    case workspace
    /// The native reader for a public comic link, as `readerRoute(for:)` makes it.
    case reader(URL)

    /// A reader route for a public comic link: `https://comics.dreamstreamstudio.ai/c/<slug>` (the reader's own
    /// normalised form, also with an `/embed` or title suffix), with no user, password or port other than 443. Only the
    /// edition (`lang`) is kept from the query, and no fragment: the page is left out, so on return the reader opens at
    /// the place it kept on this device instead of the page the link first named. Anything else is nil.
    public static func readerRoute(for url: URL) -> PresentationRoute? {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              parts.scheme?.lowercased() == "https",
              parts.host?.lowercased() == DreamStreamHosts.comicsHost,
              parts.user == nil, parts.password == nil, parts.port == nil || parts.port == 443,
              parts.percentEncodedPath.range(of: #"^/c/[A-Za-z0-9]{17}(?:/[a-z0-9-]{1,80})?/?$"#,
                                             options: .regularExpression) != nil else { return nil }
        var kept = URLComponents()
        kept.scheme = "https"
        kept.host = DreamStreamHosts.comicsHost
        kept.percentEncodedPath = parts.percentEncodedPath
        if let language = parts.queryItems?.first(where: { $0.name == "lang" })?.value,
           language.range(of: #"^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3}$"#, options: .regularExpression) != nil {
            kept.queryItems = [URLQueryItem(name: "lang", value: language)]
        }
        guard let normalised = kept.url else { return nil }
        return .reader(normalised)
    }

    /// The bytes kept in scene storage.
    public func encoded() -> Data {
        let stored: Stored
        switch self {
        case .workspace: stored = Stored(kind: Kind.workspace.rawValue, url: nil)
        case .reader(let url): stored = Stored(kind: Kind.reader.rawValue, url: url.absoluteString)
        }
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        return (try? encoder.encode(stored)) ?? Data()
    }

    /// A route from `encoded()` bytes, checked again as when it was made; nil for anything else (an empty value, an
    /// older shape, a link that is not a public comic).
    public init?(restoring data: Data) {
        guard !data.isEmpty, data.count <= 2_048,
              let stored = try? JSONDecoder().decode(Stored.self, from: data),
              let kind = Kind(rawValue: stored.kind) else { return nil }
        switch kind {
        case .workspace:
            guard stored.url == nil else { return nil }
            self = .workspace
        case .reader:
            guard let text = stored.url, let url = URL(string: text),
                  let route = PresentationRoute.readerRoute(for: url) else { return nil }
            self = route
        }
    }

    private enum Kind: String {
        case workspace, reader
    }

    private struct Stored: Codable {
        var kind: String
        var url: String?
    }
}
