import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The production share route from publicComicRoute.ts, with its page and edition parameters.
struct PublishedComicLink: Equatable, Sendable {
    let url: URL
    let endpoint: URL
    let slug: String
    let language: String?

    init?(_ input: String) {
        let raw = input.trimmingCharacters(in: .whitespacesAndNewlines)
        let hosts = ["comics.dreamstreamstudio.ai", "comic.dreamstreamstudio.ai",
                     "dreamstreamstudio.ai", "www.dreamstreamstudio.ai"]
        guard raw.utf8.count <= 600,
              var parts = URLComponents(string: raw),
              parts.scheme?.lowercased() == "https",
              let host = parts.host?.lowercased(), hosts.contains(host),
              parts.user == nil, parts.password == nil, parts.port == nil || parts.port == 443,
              parts.percentEncodedPath.range(
                of: #"^/c/[A-Za-z0-9]{17}(?:/[a-z0-9-]{1,80})?/?$"#,
                options: .regularExpression
              ) != nil else { return nil }

        slug = String(parts.percentEncodedPath.dropFirst(3).prefix(17))
        let parameters = parts.queryItems ?? []
        let requestedLanguage = parameters.first { $0.name == "lang" }?.value
        language = requestedLanguage.flatMap {
            $0.range(of: #"^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3}$"#, options: .regularExpression) != nil ? $0 : nil
        }
        var readerParameters: [URLQueryItem] = []
        if let rawPage = parameters.first(where: { $0.name == "p" })?.value?.trimmingCharacters(in: .whitespaces),
           rawPage.range(of: #"^[0-9]{1,4}$"#, options: .regularExpression) != nil,
           let page = Int(rawPage) {
            readerParameters.append(URLQueryItem(name: "p", value: String(min(page, 500))))
        }
        if let language {
            readerParameters.append(URLQueryItem(name: "lang", value: language))
        }

        parts.scheme = "https"
        parts.host = hosts[0]
        parts.port = nil
        parts.fragment = nil
        parts.queryItems = readerParameters.isEmpty ? nil : readerParameters
        guard let readerURL = parts.url else { return nil }
        url = readerURL
        parts.path = "/api/comic/public/s/\(slug)"
        parts.queryItems = nil
        guard let apiURL = parts.url else { return nil }
        endpoint = apiURL
    }
}

struct PublishedComicPreview: Equatable, Sendable {
    let title: String
    let synopsis: String
    let pageCount: Int
    let rating: String?

    private struct Envelope: Decodable {
        struct Publication: Decodable {
            struct Card: Decodable {
                struct Edition: Decodable {
                    let title: String
                    let description: String
                }
                let v: Int
                let title: String
                let description: String
                let pageCount: Int
                let i18n: [String: Edition]?
            }
            let slug: String
            let visibility: String
            let languages: [String]
            let defaultLang: String?
            let rating: String?
            let card: Card
        }
        let publication: Publication
    }

    init(data: Data, for link: PublishedComicLink) throws {
        guard let publication = try? JSONDecoder().decode(Envelope.self, from: data).publication,
              publication.slug == link.slug, ["public", "unlisted"].contains(publication.visibility),
              publication.card.v == 1, (0...500).contains(publication.card.pageCount) else {
            throw PublishedComicError.unavailable
        }
        let language = link.language.flatMap { publication.languages.contains($0) ? $0 : nil } ?? publication.defaultLang
        let edition = language.flatMap { publication.card.i18n?[$0] }
        title = edition.flatMap { $0.title.isEmpty ? nil : $0.title } ?? publication.card.title
        synopsis = edition.flatMap { $0.description.isEmpty ? nil : $0.description } ?? publication.card.description
        pageCount = publication.card.pageCount
        rating = publication.rating.flatMap { ["G", "PG", "PG-13"].contains($0) ? $0 : nil }
    }
}

enum PublishedComicError: LocalizedError, Equatable {
    case inactive, rateLimited, unavailable

    var errorDescription: String? {
        switch self {
        case .inactive: return "This comic link is no longer active."
        case .rateLimited: return "The studio is receiving a lot of requests. Try again in a minute."
        case .unavailable: return "The preview couldn’t load. You can still try the web reader."
        }
    }
}

struct PublishedComicClient {
    static func request(for link: PublishedComicLink) -> URLRequest {
        var request = URLRequest(url: link.endpoint, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpShouldHandleCookies = false
        return request
    }

    static func load(_ link: PublishedComicLink) async throws -> PublishedComicPreview {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil
        let session = URLSession(configuration: configuration)
        defer { session.finishTasksAndInvalidate() }
        let (data, response) = try await session.data(for: request(for: link))
        guard let http = response as? HTTPURLResponse else { throw PublishedComicError.unavailable }
        return try decode(data, response: http, for: link)
    }

    static func decode(_ data: Data, response: HTTPURLResponse, for link: PublishedComicLink) throws -> PublishedComicPreview {
        switch response.statusCode {
        case 404: throw PublishedComicError.inactive
        case 429: throw PublishedComicError.rateLimited
        case 200:
            guard response.url == link.endpoint, response.mimeType == "application/json" else {
                throw PublishedComicError.unavailable
            }
            return try PublishedComicPreview(data: data, for: link)
        default: throw PublishedComicError.unavailable
        }
    }
}
