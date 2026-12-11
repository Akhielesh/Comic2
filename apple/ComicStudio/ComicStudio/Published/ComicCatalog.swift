import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Public client configuration also shipped in functions/_shared/supabaseRpc.ts.
enum ComicCatalogAPI {
    static let origin = URL(string: "https://bdjfmxfmhqhzvgrhbbzm.supabase.co")!
    static let anonymousKey = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJkamZteGZtaHFoenZncmhiYnptIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzA0MTMzNjgsImV4cCI6MjA4NTk4OTM2OH0.Pvv2PXaWtRt6_o5JIyis7ZZycRRDnxOce-3gciBP5Pk"
}

struct LibraryBook: Identifiable, Sendable {
    let id: String
    let link: URL
    let title: String
    let summary: String
    let rating: String
    let cover: URL?
    let pages: Int?
}

enum PublicCatalog {
    static let pageSize = 48
    private static let ratings = ["G", "PG", "PG-13"]

    // shared/comic/originals.ts: the web catalog also excludes held/unreleased editions.
    private static let originalPageCounts = [
        "DSOriginalTree001": 15, "DSOriginalFox0001": 15, "DSOriginalNine001": 15,
        "DSOriginalPort001": 15, "DSOriginalMarg001": 30, "DSOriginalBird001": 20,
        "DSOriginalWest001": 20, "DSOriginalNite001": 15, "DSOriginalHats001": 15
    ]

    private struct Row: Decodable {
        let name, slug, title, description, creator, rating, coverPath: String?
        let shareSlug, publicCover, publishedOverview, content_rating: String?
        let studioVersion, pageCount: Int?
        let publishedAt, updatedAt: Int64?
        let is_public, is_forced_private: Bool?
    }

    /// One malformed card must not prevent the reader from opening its valid neighbors.
    private struct Candidate: Decodable {
        let row: Row?
        init(from decoder: Decoder) { row = try? Row(from: decoder) }
    }

    private static func fetch(_ url: URL, post: Bool = false) async throws -> Data {
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        request.httpShouldHandleCookies = false
        request.setValue(ComicCatalogAPI.anonymousKey, forHTTPHeaderField: "apikey")
        request.setValue("Bearer " + ComicCatalogAPI.anonymousKey, forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if post {
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = Data("{}".utf8)
        }
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse, http.url == url,
              http.statusCode == 200 || http.statusCode == 206,
              http.mimeType == "application/json" else { throw URLError(.badServerResponse) }
        return data
    }

    private static func coverURL(_ path: String?) -> URL? {
        guard let path, !path.contains(".."),
              path.range(of: #"^pub/[A-Za-z0-9]{22}/[A-Za-z0-9._/-]{1,200}$"#, options: .regularExpression) != nil
        else { return nil }
        return ComicCatalogAPI.origin.appendingPathComponent("storage/v1/object/public/comic-assets/" + path)
    }

    static func originals() async throws -> [LibraryBook] {
        let url = ComicCatalogAPI.origin.appendingPathComponent("rest/v1/rpc/comic_originals_catalog")
        return try decodeOriginals(await fetch(url, post: true))
    }

    static func decodeOriginals(_ data: Data) throws -> [LibraryBook] {
        let rows = try JSONDecoder().decode([Candidate].self, from: data)
        var seen = Set<String>()
        return rows.compactMap { candidate in
            guard let row = candidate.row, let slug = row.slug, let count = originalPageCounts[slug],
                  row.pageCount == count, row.creator == "DreamStream Studio Originals",
                  let published = row.publishedAt, published > 0, let updated = row.updatedAt, updated >= published,
                  let rating = row.rating, ratings.contains(rating), let title = row.title?.trimmingCharacters(in: .whitespacesAndNewlines),
                  !title.isEmpty, let summary = row.description, let coverPath = row.coverPath,
                  coverPath.range(of: #"^pub/[A-Za-z0-9]{22}/[A-Za-z0-9_-]+\.webp$"#, options: .regularExpression) != nil,
                  let cover = coverURL(coverPath),
                  let link = PublishedComicLink("https://comics.dreamstreamstudio.ai/c/" + slug),
                  seen.insert(slug).inserted else { return nil }
            return LibraryBook(id: slug, link: link.url, title: String(title.prefix(200)),
                               summary: String(summary.prefix(600)), rating: rating, cover: cover, pages: count)
        }
    }

    struct MemberPage: Sendable {
        let books: [LibraryBook]
        let nextOffset: Int?
    }

    static func members(offset: Int) async throws -> MemberPage {
        return try decodeMembers(await fetch(memberPageURL(offset: offset)), offset: offset)
    }

    static func memberPageURL(offset: Int) throws -> URL {
        let url = ComicCatalogAPI.origin.appendingPathComponent("rest/v1/projects")
        var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)!
        parts.queryItems = [
            URLQueryItem(name: "select", value: "name,is_public,is_forced_private,content_rating,studioVersion:state->studioVersion,shareSlug:state->shareSlug,publicCover:state->publicCover,publishedOverview:state->overview"),
            URLQueryItem(name: "is_public", value: "eq.true"),
            URLQueryItem(name: "is_forced_private", value: "not.is.true"),
            URLQueryItem(name: "state->>studioVersion", value: "eq.4"),
            URLQueryItem(name: "state->>shareSlug", value: "not.is.null"),
            URLQueryItem(name: "content_rating", value: "in.(G,PG,PG-13)"),
            URLQueryItem(name: "order", value: "created_at.desc,id.asc"),
            URLQueryItem(name: "limit", value: String(pageSize)),
            URLQueryItem(name: "offset", value: String(offset))
        ]
        guard let endpoint = parts.url else { throw URLError(.badURL) }
        return endpoint
    }

    static func decodeMembers(_ data: Data, offset: Int) throws -> MemberPage {
        let rows = try JSONDecoder().decode([Candidate].self, from: data)
        let books: [LibraryBook] = rows.compactMap { candidate in
            guard let row = candidate.row, row.is_public == true, row.is_forced_private != true,
                  row.studioVersion == 4, let rating = row.content_rating, ratings.contains(rating),
                  let slug = row.shareSlug, slug.range(of: #"^[A-Za-z0-9]{17}$"#, options: .regularExpression) != nil,
                  originalPageCounts[slug] == nil, slug != "DSOriginalTide001", slug != "DSOriginalBubl001",
                  let title = row.name?.trimmingCharacters(in: .whitespacesAndNewlines), !title.isEmpty,
                  let link = PublishedComicLink("https://comics.dreamstreamstudio.ai/c/" + slug)
            else { return nil }
            return LibraryBook(id: slug, link: link.url, title: String(title.prefix(200)),
                               summary: String((row.publishedOverview ?? "").prefix(600)), rating: rating,
                               cover: coverURL(row.publicCover), pages: nil)
        }
        return MemberPage(books: books, nextOffset: rows.count == pageSize ? offset + rows.count : nil)
    }
}
