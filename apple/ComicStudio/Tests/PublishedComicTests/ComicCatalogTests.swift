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

    private func parameters(_ url: URL) throws -> [String: String] {
        let query = try XCTUnwrap(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems)
        return Dictionary(uniqueKeysWithValues: query.map { ($0.name, $0.value ?? "") })
    }

    func testEveryListingLeavesOutComicsWaitingForTheirRelease() throws {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let released = "(state->>releaseAt.is.null,state->>releaseAt.lte.1800000000000)"
        for url in [try PublicCatalog.memberPageURL(offset: 0, now: now), try PublicCatalog.seriesURL(now: now),
                    try PublicCatalog.searchURL(title: "lantern", now: now)] {
            let asked = try parameters(url)
            XCTAssertEqual(asked["or"], released)
            XCTAssertEqual(asked["is_public"], "eq.true")
            XCTAssertEqual(asked["is_forced_private"], "not.is.true")
            XCTAssertEqual(asked["content_rating"], "in.(G,PG,PG-13)")
        }
        XCTAssertEqual(try parameters(PublicCatalog.memberPageURL(offset: 0, now: now))["state->>setKind"], "is.null")
        XCTAssertEqual(try parameters(PublicCatalog.seriesURL(now: now))["state->>setKind"], "not.is.null")

        // The rows are checked again: later, held for its time, as text, and past.
        let rows = [changing(member, "releaseAt", 1_800_000_000_001),
                    changing(changing(member, "shareSlug", "QrStUvWxYzAbCdEfG"), "releaseAt", "1800000000001"),
                    changing(changing(member, "shareSlug", "KlMnOpQrStUvWxYzA"), "releaseAt", 1_799_999_999_999)]
        let page = try PublicCatalog.decodeMembers(JSONSerialization.data(withJSONObject: rows), offset: 0, now: now)
        XCTAssertEqual(page.books.map(\.id), ["KlMnOpQrStUvWxYzA"])
    }

    func testTitleSearchMatchesTheTypedCharactersOnly() throws {
        XCTAssertEqual(try parameters(PublicCatalog.searchURL(title: "  50%  off_* C\\D "))["name"],
                       "ilike.*50\\% off\\_ C\\\\D*")
        // A plus sign must not reach the server as a space.
        XCTAssertTrue(try PublicCatalog.searchURL(title: "One + One").absoluteString.contains("One%20%2B%20One"))
    }

    func testEarlierReadsAreAskedForByTheirSlugsUnderTheSameRule() throws {
        let url = try PublicCatalog.slugsURL([slug, "not a slug", "QrStUvWxYzAbCdEfG"],
                                             now: Date(timeIntervalSince1970: 1_800_000_000))
        let query = try XCTUnwrap(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems)
        func values(_ name: String) -> [String] { query.filter { $0.name == name }.compactMap(\.value) }
        XCTAssertEqual(values("state->>shareSlug"), ["in.(\(slug),QrStUvWxYzAbCdEfG)", "not.is.null"])
        XCTAssertEqual(values("is_public"), ["eq.true"])
        XCTAssertEqual(values("is_forced_private"), ["not.is.true"])
        XCTAssertEqual(values("content_rating"), ["in.(G,PG,PG-13)"])
        XCTAssertEqual(values("or"), ["(state->>releaseAt.is.null,state->>releaseAt.lte.1800000000000)"])
    }

    /// A series' older issues go the same way, a page of comics at a time.
    func testOneRequestAsksForNoMoreIssuesThanAnAnswerHolds() throws {
        let slugs = (1...100).map { String(format: "Issue%012d", $0) }
        let requests = LibraryCatalog.requests(for: slugs)
        XCTAssertEqual(LibraryCatalog.askedAtOnce, PublicCatalog.pageSize)
        for (asked, from) in zip(requests, [1, 49, 97]) {
            let url = try PublicCatalog.slugsURL(asked, now: Date(timeIntervalSince1970: 1_800_000_000))
            let query = try XCTUnwrap(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems)
            func values(_ name: String) -> [String] { query.filter { $0.name == name }.compactMap(\.value) }
            XCTAssertEqual(values("state->>shareSlug").first,
                           "in.(" + slugs[(from - 1)..<min(from + 47, 100)].joined(separator: ",") + ")")
            XCTAssertEqual(values("limit"), ["48"])
            XCTAssertEqual(values("content_rating"), ["in.(G,PG,PG-13)"])
            XCTAssertEqual(values("or"), ["(state->>releaseAt.is.null,state->>releaseAt.lte.1800000000000)"])
            XCTAssertLessThan(url.absoluteString.utf8.count, 4_000)
        }
        let tooMany = try PublicCatalog.slugsURL(slugs).absoluteString.removingPercentEncoding ?? ""
        XCTAssertTrue(tooMany.contains(slugs[47] + ")"), "Never more than one answer holds.")
        XCTAssertFalse(tooMany.contains(slugs[48]))
    }

    func testACardCarriesItsPublishedFactsAndSurvivesOddOnes() throws {
        var row = member
        row["studioPages"] = 12
        row["shownStyle"] = " Ink and wash "
        row["shownAspect"] = "3:2"
        var odd = changing(member, "shareSlug", "QrStUvWxYzAbCdEfG")
        odd["studioPages"] = ["12"]
        odd["shownStyle"] = 7
        odd["shownAspect"] = "wide"
        let books = try PublicCatalog.decodeMembers(JSONSerialization.data(withJSONObject: [row, odd]), offset: 0).books
        let first = try XCTUnwrap(books.first)
        XCTAssertEqual(first.pages, 12)
        XCTAssertEqual(first.style, "Ink and wash")
        XCTAssertTrue(first.isLandscape)
        XCTAssertFalse(first.isOriginal)
        XCTAssertNil(first.creator, "A listing never says who made a member's comic.")
        XCTAssertEqual(books.count, 2)
        XCTAssertNil(books.last?.pages)
        XCTAssertNil(books.last?.style)
        XCTAssertEqual(books.last?.isLandscape, false)
    }

    /// What the last version asked for a page of the list, a title and an address, word for word.
    func testTheRequestsAskForOneMoreFieldAndNothingElse() throws {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let columns = "name,is_public,is_forced_private,content_rating,studioVersion:state->studioVersion,"
            + "shareSlug:state->shareSlug,publicCover:state->publicCover,publishedOverview:state->overview,"
            + "releaseAt:state->releaseAt,setKind:state->setKind,studioPages:state->studioPages,"
            + "shownStyle:state->styleCategory,shownAspect:state->styleAspectRatio"
        let rule = "is_public=eq.true&is_forced_private=not.is.true&state->>studioVersion=eq.4&state->>shareSlug=not.is.null"
            + "&content_rating=in.(G,PG,PG-13)&or=(state->>releaseAt.is.null,state->>releaseAt.lte.1800000000000)"
        let asked = [
            (try PublicCatalog.memberPageURL(offset: 48, now: now),
             "&state->>setKind=is.null&order=created_at.desc,id.asc&limit=48&offset=48&"),
            (try PublicCatalog.searchURL(title: "lantern", now: now),
             "&state->>setKind=is.null&name=ilike.*lantern*&order=created_at.desc,id.asc&limit=48&"),
            (try PublicCatalog.slugsURL([slug], now: now),
             "&state->>setKind=is.null&state->>shareSlug=in.(\(slug))&limit=48&")
        ]
        for (url, rows) in asked {
            XCTAssertEqual(try XCTUnwrap(url.query?.removingPercentEncoding),
                           "select=" + columns + ",cameOut:state->publishedAt" + rows + rule)
        }
        XCTAssertFalse(try PublicCatalog.seriesURL(now: now).absoluteString.contains("publishedAt"))
    }

    func testAComicsDayIsReadWhereItIsOneAndNeverCostsTheComic() throws {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        func day(_ facts: [String: Any]) throws -> Date? {
            let row = member.merging(facts) { $1 }
            let books = try PublicCatalog.decodeMembers(JSONSerialization.data(withJSONObject: [row]), offset: 0, now: now).books
            return try XCTUnwrap(books.first, "\(facts)").cameOut
        }
        let published = 1_799_999_000_000
        XCTAssertEqual(try day(["cameOut": published]), now.addingTimeInterval(-1_000))
        XCTAssertEqual(try day(["cameOut": published, "releaseAt": published + 400_000]), now.addingTimeInterval(-600))
        XCTAssertEqual(try day(["cameOut": published, "releaseAt": published - 400_000]), now.addingTimeInterval(-1_000))
        XCTAssertNil(try day([:]))
        for odd: Any in [NSNull(), "\(published)", "2027-01-15", 1_800_000_000_001, 0, -5, true, [published], ["at": published]] {
            XCTAssertNil(try day(["cameOut": odd]), "\(odd)")
        }
    }

    func testSeriesListTheirIssuesAndNeverSitAmongTheComics() throws {
        var series = changing(member, "name", "Moon Pirates")
        series["setKind"] = "series"
        series["setMembers"] = [["s": "QrStUvWxYzAbCdEfG", "n": 1], ["s": "not a slug", "n": 2], ["s": slug, "n": 3]]
        var collection = changing(series, "setKind", "collection")
        collection["shareSlug"] = "KlMnOpQrStUvWxYzA"
        let rows = [series, collection, member, changing(series, "setKind", "folder"),
                    changing(changing(series, "shareSlug", "ZzStUvWxYzAbCdEfG"), "setMembers", [[String: Any]]())]
        let data = try JSONSerialization.data(withJSONObject: rows)
        let found = try PublicCatalog.decodeSeries(data)
        XCTAssertEqual(found.map(\.title), ["Moon Pirates", "Moon Pirates"])
        XCTAssertEqual(found.map(\.isCollection), [false, true])
        XCTAssertEqual(found.first?.issues, [.init(comic: "QrStUvWxYzAbCdEfG", number: 1), .init(comic: slug, number: 3)])
        XCTAssertEqual(try PublicCatalog.decodeMembers(data, offset: 0).books.map(\.title), ["Lantern Riders"])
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
        XCTAssertEqual(books.first?.style, "Western travel poster")
        XCTAssertEqual(books.first?.isLandscape, true)
        XCTAssertEqual(books.first?.isOriginal, true)
        XCTAssertEqual(books.first?.cameOut, Date(timeIntervalSince1970: 1), "The answer has had it all along.")

        let fox = changing(changing(original, "slug", "DSOriginalFox0001"), "pageCount", 15)
        let bird = changing(original, "slug", "DSOriginalBird001")
        let listed = try PublicCatalog.decodeOriginals(JSONSerialization.data(withJSONObject: [fox, original, bird]))
        XCTAssertEqual(listed.map(\.id), ["DSOriginalWest001", "DSOriginalBird001", "DSOriginalFox0001"],
                       "They come in the app's order, whatever the server's is.")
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
            .init(method: "GET", host: host, path: "/rest/v1/projects", steps: [.respond(503, json: "{}", headers: ["Retry-After": "2"])])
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
            XCTAssertEqual(RequestOutcome.classify(error), .transient(retryAfter: 2), "It is asked again.")
        }
    }
    #endif
}
