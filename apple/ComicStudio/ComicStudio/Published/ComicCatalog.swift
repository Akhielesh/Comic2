#if canImport(ComicKit)
import ComicKit
#endif
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// ComicCatalogAPI (the Supabase origin and public anonymous key) lives in Kit/Core/DreamStreamHosts.swift.

/// The public catalog the web Library reads (services/publicListing.ts, services/studioOriginals.ts and
/// components/PublicGallery.tsx): the Studio Originals, the members' published comics and their series, all with the
/// public anonymous key.
enum PublicCatalog {
    static let pageSize = 48
    private static let seriesLimit = 24

    private struct Row: Decodable {
        let name, slug, title, description, creator, rating, coverPath: String?
        let shareSlug, publicCover, publishedOverview, content_rating: String?
        let studioVersion, pageCount: Int?
        let publishedAt, updatedAt: Int64?
        let is_public, is_forced_private: Bool?
        let setKind: String?
        let setMembers: [Issue]?
        let releaseAt, studioPages, shownStyle, shownAspect: Loose?
        /// A member's `publishedAt`, under a name of its own: the Originals' is read strictly, and here any row may lack it.
        let cameOut: Loose?
    }

    /// A series' issue: its comic's slug and its number.
    private struct Issue: Decodable {
        let s: String?
        let n: Int?
    }

    /// A card fact from the listing's state, which may hold a number or text. An unexpected value is no fact, and never
    /// costs the comic its card.
    private struct Loose: Decodable {
        let number: Double?
        let text: String?

        init(from decoder: Decoder) throws {
            let value = try decoder.singleValueContainer()
            text = try? value.decode(String.self)
            number = (try? value.decode(Double.self)) ?? text.flatMap(Double.init)
        }

        /// A time the server wrote is a number. Text in its place is none.
        var moment: Double? { text == nil ? number : nil }
    }

    /// One malformed card must not prevent the reader from opening its valid neighbors.
    private struct Candidate: Decodable {
        let row: Row?
        init(from decoder: Decoder) { row = try? Row(from: decoder) }
    }

    private static func fetch(_ url: URL, post: Bool = false, transport: any HTTPTransport) async throws -> Data {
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
        let (data, http) = try await transport.send(request)
        // The status is told: a server that is waking or busy is asked again, and a refusal is not.
        guard http.statusCode == 200 || http.statusCode == 206 else { throw APIFailure(response: http, body: Data()) }
        guard http.url == url, http.mimeType == "application/json" else { throw URLError(.badServerResponse) }
        return data
    }

    private static func coverURL(_ path: String?) -> URL? {
        guard let path, !path.contains(".."),
              path.range(of: #"^pub/[A-Za-z0-9]{22}/[A-Za-z0-9._/-]{1,200}$"#, options: .regularExpression) != nil
        else { return nil }
        return ComicCatalogAPI.origin.appendingPathComponent("storage/v1/object/public/comic-assets/" + path)
    }

    static func originals(transport: any HTTPTransport = URLSessionTransport.shared) async throws -> [LibraryComic] {
        let url = ComicCatalogAPI.origin.appendingPathComponent("rest/v1/rpc/comic_originals_catalog")
        return try decodeOriginals(await fetch(url, post: true, transport: transport))
    }

    static func decodeOriginals(_ data: Data, now: Date = Date()) throws -> [LibraryComic] {
        let rows = try JSONDecoder().decode([Candidate].self, from: data)
        var seen = Set<String>()
        return StudioOriginals.inOrder(rows.compactMap { candidate in
            guard let row = candidate.row, let slug = row.slug, let edition = StudioOriginals.edition(slug),
                  row.pageCount == edition.pages, row.creator == StudioOriginals.creator,
                  let published = row.publishedAt, published > 0, let updated = row.updatedAt, updated >= published,
                  let rating = row.rating, LibraryComic.ratings.contains(rating), let title = tidy(row.title),
                  let summary = row.description, let coverPath = row.coverPath,
                  coverPath.range(of: #"^pub/[A-Za-z0-9]{22}/[A-Za-z0-9_-]+\.webp$"#, options: .regularExpression) != nil,
                  let cover = coverURL(coverPath), let link = DreamStreamHosts.publicComicLink(slug),
                  seen.insert(slug).inserted else { return nil }
            return LibraryComic(id: slug, link: link, title: title, summary: String(summary.prefix(600)),
                                creator: StudioOriginals.creator, rating: rating, style: edition.style,
                                pages: edition.pages, cover: cover, isLandscape: edition.isLandscape,
                                readsRightToLeft: edition.readsRightToLeft, isOriginal: true,
                                cameOut: LibraryComic.dayOut(published: Double(published), released: nil, now: now))
        })
    }

    private static func tidy(_ text: String?) -> String? {
        guard let text = text?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else { return nil }
        return String(text.prefix(200))
    }

    // MARK: Members' comics

    struct MemberPage: Sendable {
        let books: [LibraryComic]
        let nextOffset: Int?
    }

    static func members(offset: Int, transport: any HTTPTransport = URLSessionTransport.shared) async throws -> MemberPage {
        return try decodeMembers(await fetch(memberPageURL(offset: offset), transport: transport), offset: offset)
    }

    /// The comics whose title holds `title`, as the web Library's search asks: the first page, newest first.
    static func members(titled title: String,
                        transport: any HTTPTransport = URLSessionTransport.shared) async throws -> MemberPage {
        return try decodeMembers(await fetch(searchURL(title: title), transport: transport), offset: 0)
    }

    /// Those of `slugs` that are still listed, as the web Library checks earlier reads that are not on its first page.
    static func members(slugs: [String],
                        transport: any HTTPTransport = URLSessionTransport.shared) async throws -> [LibraryComic] {
        return try decodeMembers(await fetch(slugsURL(slugs), transport: transport), offset: 0).books
    }

    /// Everything the card shows, and what the listing rule reads (`isPubliclyListed`).
    private static let cardColumns = "name,is_public,is_forced_private,content_rating,"
        + "studioVersion:state->studioVersion,shareSlug:state->shareSlug,publicCover:state->publicCover,"
        + "publishedOverview:state->overview,releaseAt:state->releaseAt,setKind:state->setKind,"
        + "studioPages:state->studioPages,shownStyle:state->styleCategory,shownAspect:state->styleAspectRatio,"
        + "cameOut:state->publishedAt"

    static func memberPageURL(offset: Int, now: Date = Date()) throws -> URL {
        try listingURL([
            URLQueryItem(name: "select", value: cardColumns),
            URLQueryItem(name: "state->>setKind", value: "is.null"),
            URLQueryItem(name: "order", value: "created_at.desc,id.asc"),
            URLQueryItem(name: "limit", value: String(pageSize)),
            URLQueryItem(name: "offset", value: String(offset))
        ], now: now)
    }

    static func searchURL(title: String, now: Date = Date()) throws -> URL {
        // The words are matched as they are typed: PostgreSQL's wildcards, and PostgREST's own (*), are not the
        // person's.
        var escaped = ""
        for character in LibrarySearch.titleWords(title) {
            if "\\%_".contains(character) { escaped.append("\\") }
            escaped.append(character)
        }
        return try listingURL([
            URLQueryItem(name: "select", value: cardColumns),
            URLQueryItem(name: "state->>setKind", value: "is.null"),
            URLQueryItem(name: "name", value: "ilike.*" + escaped + "*"),
            URLQueryItem(name: "order", value: "created_at.desc,id.asc"),
            URLQueryItem(name: "limit", value: String(pageSize))
        ], now: now)
    }

    /// One answer holds a page of comics, so no more than that many are asked for; `LibraryCatalog.requests(for:)`
    /// parts a longer list.
    static func slugsURL(_ slugs: [String], now: Date = Date()) throws -> URL {
        let known = slugs.filter(LibraryComic.isSlug).prefix(pageSize)
        return try listingURL([
            URLQueryItem(name: "select", value: cardColumns),
            URLQueryItem(name: "state->>setKind", value: "is.null"),
            URLQueryItem(name: "state->>shareSlug", value: "in.(" + known.joined(separator: ",") + ")"),
            URLQueryItem(name: "limit", value: String(pageSize))
        ], now: now)
    }

    /// The listing rule (`filterPublicListing`), the same for every read of members' rows: published, not held, rated
    /// for a public surface, and not waiting for its release time.
    private static func listingURL(_ items: [URLQueryItem], now: Date) throws -> URL {
        let url = ComicCatalogAPI.origin.appendingPathComponent("rest/v1/projects")
        guard var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { throw URLError(.badURL) }
        let release = String(Int64(now.timeIntervalSince1970 * 1_000))
        parts.queryItems = items + [
            URLQueryItem(name: "is_public", value: "eq.true"),
            URLQueryItem(name: "is_forced_private", value: "not.is.true"),
            URLQueryItem(name: "state->>studioVersion", value: "eq.4"),
            URLQueryItem(name: "state->>shareSlug", value: "not.is.null"),
            URLQueryItem(name: "content_rating", value: "in.(G,PG,PG-13)"),
            URLQueryItem(name: "or", value: "(state->>releaseAt.is.null,state->>releaseAt.lte.\(release))")
        ]
        // URLComponents leaves a plus sign as it is, and the server would read it as a space.
        parts.percentEncodedQuery = parts.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        guard let endpoint = parts.url else { throw URLError(.badURL) }
        return endpoint
    }

    /// The listing rule on a row that came back (`isPubliclyListed`): its comic's slug, title and rating.
    private static func listed(_ row: Row, now: Date) -> (slug: String, title: String, rating: String)? {
        guard row.is_public == true, row.is_forced_private != true, row.studioVersion == 4,
              let rating = row.content_rating, LibraryComic.ratings.contains(rating),
              let slug = row.shareSlug, LibraryComic.isSlug(slug), StudioOriginals.edition(slug) == nil,
              !StudioOriginals.held.contains(slug), let title = tidy(row.name) else { return nil }
        if let release = row.releaseAt?.number, release > now.timeIntervalSince1970 * 1_000 { return nil }
        return (slug, title, rating)
    }

    static func decodeMembers(_ data: Data, offset: Int, now: Date = Date()) throws -> MemberPage {
        let rows = try JSONDecoder().decode([Candidate].self, from: data)
        let books: [LibraryComic] = rows.compactMap { candidate in
            guard let row = candidate.row, row.setKind == nil, let comic = listed(row, now: now),
                  let link = DreamStreamHosts.publicComicLink(comic.slug) else { return nil }
            return LibraryComic(id: comic.slug, link: link, title: comic.title,
                                summary: String((row.publishedOverview ?? "").prefix(600)), rating: comic.rating,
                                style: styleName(row.shownStyle?.text), pages: pageCount(row.studioPages?.number),
                                cover: coverURL(row.publicCover), isLandscape: isLandscape(row.shownAspect?.text),
                                cameOut: LibraryComic.dayOut(published: row.cameOut?.moment,
                                                             released: row.releaseAt?.number, now: now))
        }
        return MemberPage(books: books, nextOffset: rows.count == pageSize ? offset + rows.count : nil)
    }

    private static func styleName(_ text: String?) -> String? {
        guard let name = tidy(text), name.count <= 60 else { return nil }
        return name
    }

    private static func pageCount(_ number: Double?) -> Int? {
        guard let number, number >= 1, number <= 500 else { return nil }
        return Int(number)
    }

    /// Whether a page aspect such as "3:2" is wider than it is tall.
    private static func isLandscape(_ aspect: String?) -> Bool {
        let sides = (aspect ?? "").split(separator: ":").compactMap { Double($0) }
        return sides.count == 2 && sides[1] > 0 && sides[0] > sides[1]
    }

    // MARK: Series and collections

    static func series(transport: any HTTPTransport = URLSessionTransport.shared) async throws -> [LibrarySeries] {
        return try decodeSeries(await fetch(seriesURL(), transport: transport))
    }

    static func seriesURL(now: Date = Date()) throws -> URL {
        try listingURL([
            URLQueryItem(name: "select", value: "name,is_public,is_forced_private,content_rating,"
                + "studioVersion:state->studioVersion,shareSlug:state->shareSlug,setKind:state->setKind,"
                + "setMembers:state->setMembers"),
            URLQueryItem(name: "state->>setKind", value: "not.is.null"),
            URLQueryItem(name: "order", value: "created_at.desc.nullslast"),
            URLQueryItem(name: "limit", value: String(seriesLimit))
        ], now: now)
    }

    static func decodeSeries(_ data: Data, now: Date = Date()) throws -> [LibrarySeries] {
        let rows = try JSONDecoder().decode([Candidate].self, from: data)
        var seen = Set<String>()
        return rows.compactMap { candidate in
            guard let row = candidate.row, let kind = row.setKind, kind == "series" || kind == "collection",
                  let set = listed(row, now: now), seen.insert(set.slug).inserted else { return nil }
            let issues = (row.setMembers ?? []).compactMap { member -> LibrarySeries.Issue? in
                guard let slug = member.s, LibraryComic.isSlug(slug), let number = member.n else { return nil }
                return LibrarySeries.Issue(comic: slug, number: number)
            }
            guard !issues.isEmpty else { return nil }
            return LibrarySeries(id: set.slug, title: set.title, isCollection: kind == "collection", issues: issues)
        }
    }
}
