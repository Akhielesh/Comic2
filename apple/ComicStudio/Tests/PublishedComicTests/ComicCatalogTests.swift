import ComicKit
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import PublishedComicContract

final class ComicCatalogTests: XCTestCase {
    private let slug = "AbCdEfGhIjKlMnOpQ"
    private let coverPath = "pub/1234567890123456789012/cover.webp"

    // Projected PostgREST columns from PublicGallery's public-project listing.
    private var member: [String: Any] {
        ["name": "Lantern Riders", "studioVersion": 4, "shareSlug": slug,
         "is_public": true, "is_forced_private": false, "content_rating": "PG",
         "publicCover": coverPath, "publishedOverview": "A story in the rain."]
    }

    private func changing(_ row: [String: Any], _ key: String, _ value: Any) -> [String: Any] {
        var updated = row
        updated[key] = value
        return updated
    }

    func testListingHonorsTheWebGateAndRendersOnlyPublishedCoverCopies() throws {
        let missingCover = changing(changing(member, "shareSlug", "QrStUvWxYzAbCdEfG"),
                                    "publicCover", "users/private-draft.webp")
        let rows: [[String: Any]] = [
            member, missingCover, changing(member, "is_public", false),
            changing(member, "is_forced_private", true), changing(member, "content_rating", "R"),
            changing(member, "content_rating", NSNull()), changing(member, "studioVersion", "4"),
            changing(member, "shareSlug", ""), changing(member, "shareSlug", "DSOriginalWest001"),
            changing(member, "shareSlug", "DSOriginalTide001")
        ]
        let page = try PublicCatalog.decodeMembers(JSONSerialization.data(withJSONObject: rows), offset: 0)
        XCTAssertEqual(page.books.map(\.id), [slug, "QrStUvWxYzAbCdEfG"])
        let first = try XCTUnwrap(page.books.first)
        let last = try XCTUnwrap(page.books.last)
        XCTAssertEqual(first.link.absoluteString, "https://comics.dreamstreamstudio.ai/c/" + slug)
        XCTAssertEqual(first.cover, ComicCatalogAPI.origin.appendingPathComponent("storage/v1/object/public/comic-assets/" + coverPath))
        XCTAssertNil(last.cover)
        XCTAssertNil(page.nextOffset)
    }

    func testNextOffsetCountsReceivedRowsEvenWhenOneFailsTheBackstop() throws {
        var rows = (0..<48).map { changing(member, "shareSlug", String(format: "%017d", $0)) }
        rows[0]["is_forced_private"] = true
        let page = try PublicCatalog.decodeMembers(JSONSerialization.data(withJSONObject: rows), offset: 48)
        XCTAssertEqual(page.books.count, 47)
        XCTAssertEqual(page.nextOffset, 96)
        let query = try XCTUnwrap(URLComponents(url: PublicCatalog.memberPageURL(offset: 96), resolvingAgainstBaseURL: false)?.queryItems)
        let parameters = Dictionary(uniqueKeysWithValues: query.map { ($0.name, $0.value ?? "") })
        XCTAssertEqual(parameters["is_public"], "eq.true")
        XCTAssertEqual(parameters["is_forced_private"], "not.is.true")
        XCTAssertEqual(parameters["state->>studioVersion"], "eq.4")
        XCTAssertEqual(parameters["state->>shareSlug"], "not.is.null")
        XCTAssertEqual(parameters["content_rating"], "in.(G,PG,PG-13)")
        XCTAssertEqual(parameters["offset"], "96")
        XCTAssertEqual(parameters["limit"], "48")
    }

    func testOriginalsHonorTheEditorialCatalogAndRejectMalformedOrDuplicateRows() throws {
        let original: [String: Any] = [
            "slug": "DSOriginalWest001", "title": "West of the Glass Hills", "description": "",
            "creator": "DreamStream Studio Originals", "rating": "PG", "pageCount": 20,
            "publishedAt": 1000, "updatedAt": 1000, "coverPath": coverPath
        ]
        let rows = [original, original, changing(original, "rating", "R"),
                    changing(original, "creator", "Other"), changing(original, "updatedAt", 900),
                    changing(original, "slug", "DSOriginalBubl001"), changing(original, "pageCount", 15),
                    changing(original, "coverPath", "pub/1234567890123456789012/other.jpg"),
                    changing(original, "coverPath", "pub/1234567890123456789012/../private")]
        for rejected in rows.dropFirst(2) {
            XCTAssertTrue(try PublicCatalog.decodeOriginals(JSONSerialization.data(withJSONObject: [rejected])).isEmpty)
        }
        let books = try PublicCatalog.decodeOriginals(JSONSerialization.data(withJSONObject: rows))
        XCTAssertEqual(books.map(\.id), ["DSOriginalWest001"])
        XCTAssertEqual(books.first?.pages, 20)
    }

    #if DEBUG
    /// The scenario LibrarySmokeTests passes to the app (COMIC_UI_TEST_SCENARIO) answers the catalog's two reads with
    /// the request shape PublicCatalog sends, so the UI test fails only for the UI.
    func testTheLibraryUITestScenarioAnswersTheCatalog() async throws {
        let scenario = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .appendingPathComponent("../../ComicStudioUITests/LibraryOriginalsScenario.json").standardizedFileURL
        let transport = try ScriptedTransport(json: Data(contentsOf: scenario))
        let originals = try await PublicCatalog.originals(transport: transport)
        XCTAssertEqual(originals.map(\.id), ["DSOriginalWest001", "DSOriginalBird001", "DSOriginalFox0001",
                                              "DSOriginalNite001"])
        XCTAssertEqual(originals.first?.title, "West of the Glass Hills")
        let members = try await PublicCatalog.members(offset: 0, transport: transport)
        XCTAssertTrue(members.books.isEmpty)
        XCTAssertNil(members.nextOffset)

        let requests = await transport.recorded()
        XCTAssertEqual(requests.map(\.method), ["POST", "GET"])
        XCTAssertEqual(requests.map(\.path), ["/rest/v1/rpc/comic_originals_catalog", "/rest/v1/projects"])
        XCTAssertTrue(requests.allSatisfy(\.matched))
        XCTAssertTrue(requests.allSatisfy { $0.headerNames.contains("apikey") && $0.headerNames.contains("authorization") })
    }

    func testTheCatalogRefusesAnAnswerThatIsNotJSONOrNotOK() async throws {
        let host = ComicCatalogAPI.origin.host ?? ""
        let transport = try ScriptedTransport(routes: [
            .init(method: "POST", host: host, path: "/rest/v1/rpc/comic_originals_catalog",
                  steps: [.respond(200, json: "[]", headers: ["Content-Type": "text/html"])]),
            .init(method: "GET", host: host, path: "/rest/v1/projects", steps: [.respond(503, json: "{}")])
        ])
        do {
            _ = try await PublicCatalog.originals(transport: transport)
            XCTFail("An HTML answer must not read as a catalog.")
        } catch {
            XCTAssertEqual((error as? URLError)?.code, .badServerResponse)
        }
        do {
            _ = try await PublicCatalog.members(offset: 0, transport: transport)
            XCTFail("A 503 must not read as an empty catalog.")
        } catch {
            XCTAssertEqual((error as? URLError)?.code, .badServerResponse)
        }
    }
    #endif
}
