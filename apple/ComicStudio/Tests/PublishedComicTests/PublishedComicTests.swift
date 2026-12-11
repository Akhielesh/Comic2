import XCTest
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
@testable import PublishedComicContract

final class PublishedComicTests: XCTestCase {
    // Slug, card, and envelope from dreamstreamcomicstudio/api-proxy/src/publicComic.test.ts.
    let slug = "Ab3dEf6hIj9kLm2nP"
    var canonical: String { "https://comics.dreamstreamstudio.ai/c/\(slug)" }

    func testWebRouteAndPageEditionHandoff() throws {
        let link = try XCTUnwrap(PublishedComicLink(" https://comic.dreamstreamstudio.ai/c/\(slug)/spice-run?p=9999&token=x&lang=zh-Hans#extra "))
        XCTAssertEqual(link.url.absoluteString, "\(canonical)/spice-run?p=500&lang=zh-Hans")
        XCTAssertEqual(link.endpoint.absoluteString, "https://comics.dreamstreamstudio.ai/api/comic/public/s/\(slug)")
        XCTAssertEqual(PublishedComicLink("\(canonical)/embed/?p=0&lang=en")?.url.absoluteString, "\(canonical)/embed/?p=0&lang=en")
        XCTAssertEqual(PublishedComicLink("\(canonical)?p=1e3&lang=invalid")?.url.absoluteString, canonical)
    }

    func testRejectsForeignHostsCredentialsAndMalformedPaths() {
        for input in [
            "https://evil.test/c/\(slug)", "https://comics.dreamstreamstudio.ai.evil.test/c/\(slug)",
            "http://comics.dreamstreamstudio.ai/c/\(slug)", "https://user@comics.dreamstreamstudio.ai/c/\(slug)",
            "https://comics.dreamstreamstudio.ai:9443/c/\(slug)", "https://comics.dreamstreamstudio.ai/c/short",
            canonical + "x", canonical + "/a/b", canonical + "/Bad", canonical + "%2Fembed"
        ] { XCTAssertNil(PublishedComicLink(input), input) }
    }

    func testNativePreviewDecodesFrozenWebCard() throws {
        let link = try XCTUnwrap(PublishedComicLink(canonical + "?lang=hi"))
        let file = try XCTUnwrap(Bundle.module.url(forResource: "publication", withExtension: "json"))
        let data = try Data(contentsOf: file)
        let http = try response(200, endpoint: link.endpoint)
        let preview = try PublishedComicClient.decode(data, response: http, for: link)
        XCTAssertEqual(preview.title, "मसाले की दौड़")
        XCTAssertEqual(preview.synopsis, "A courier races.")
        XCTAssertEqual(preview.pageCount, 2)
        XCTAssertEqual(preview.rating, "PG")
        let request = PublishedComicClient.request(for: link)
        XCTAssertEqual(request.url, link.endpoint)
        XCTAssertEqual(request.httpMethod, "GET")
        XCTAssertFalse(request.httpShouldHandleCookies)
        XCTAssertNil(request.value(forHTTPHeaderField: "Authorization"))
    }

    func testFailureStatesAndMalformedResponses() throws {
        let link = try XCTUnwrap(PublishedComicLink(canonical))
        let outcomes: [(Int, PublishedComicError)] = [
            (401, .denied), (403, .denied), (404, .inactive), (410, .inactive),
            (408, .temporarilyUnavailable), (429, .rateLimited), (500, .temporarilyUnavailable),
            (503, .temporarilyUnavailable), (302, .unavailable), (200, .unavailable)
        ]
        for (status, expected) in outcomes {
            let http = try response(status, endpoint: link.endpoint)
            XCTAssertThrowsError(try PublishedComicClient.decode(Data(), response: http, for: link)) {
                XCTAssertEqual($0 as? PublishedComicError, expected)
            }
        }
        let file = try XCTUnwrap(Bundle.module.url(forResource: "publication", withExtension: "json"))
        let fixture = try String(contentsOf: file, encoding: .utf8)
        let http = try response(200, endpoint: link.endpoint)
        let mismatched = Data(fixture.replacingOccurrences(of: slug, with: "AbCdEfGhIjKlMnOpQ").utf8)
        XCTAssertThrowsError(try PublishedComicClient.decode(mismatched, response: http, for: link))
    }

    // Legacy document from the publication service's legacy-snapshot.golden.json. Bilingual is
    // a smaller public projection using publicI18n's line-ID shape and the production edge URL map.
    private func bookFixture(_ name: String, _ mutate: ((inout [String: Any]) -> Void)? = nil) throws -> Data {
        let file = try XCTUnwrap(Bundle.module.url(forResource: name, withExtension: "json"))
        let data = try Data(contentsOf: file)
        guard let mutate else { return data }
        var object = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        mutate(&object)
        return try JSONSerialization.data(withJSONObject: object)
    }

    func testLegacySnapshotAndCoverLocator() throws {
        let link = try XCTUnwrap(PublishedComicLink(canonical + "?p=0"))
        let book = try PublishedBook(data: bookFixture("legacy-book"), for: link)
        let pages = book.pages(in: "en")
        XCTAssertEqual(pages.map(\.id), ["cover", "pg_1", "pg_2"])
        XCTAssertEqual(pages.map(\.number), [0, 1, 2])
        XCTAssertEqual(book.initialPage(in: pages), 0)
        XCTAssertNil(book.preview.rating)
        XCTAssertTrue(book.isUnlisted)
        XCTAssertTrue(book.needsWebRenderer)
        XCTAssertTrue(pages[1].transcript.contains("Maya says: “Line 1.1”"))
        XCTAssertEqual(pages[1].imageURL?.host, "bdjfmxfmhqhzvgrhbbzm.supabase.co")
    }

    func testEditionFallbackAndVisualPanelOrder() throws {
        let link = try XCTUnwrap(PublishedComicLink(canonical + "?lang=hi-IN&p=2"))
        let book = try PublishedBook(data: bookFixture("bilingual-book"), for: link)
        XCTAssertEqual(book.selectedLanguage, "hi")
        XCTAssertEqual(book.languages, ["en", "hi"])
        XCTAssertEqual(book.title(in: "hi"), "मसाले की दौड़")
        XCTAssertTrue(book.isRightToLeft)
        let pages = book.pages(in: "hi")
        XCTAssertEqual(pages[book.initialPage(in: pages)].id, "pg_2")
        XCTAssertEqual(pages[0].transcript, "मसाले की दौड़\nA courier races.\nA cyclist races the rain.")
        XCTAssertTrue(pages[1].transcript.contains("Panel 1. Maya says: “चलो!” Caption: भोर में।"))
        XCTAssertTrue(pages[1].transcript.contains("Panel 2. Sound effect: KRAK"))
        XCTAssertTrue(pages[2].transcript.contains("Caption: कहानी पूरी हुई।"))
        XCTAssertTrue(pages[2].transcript.contains("Caption: Come back tomorrow."))
        XCTAssertEqual(pages[1].transcriptRuns.first { $0.text == "चलो!" }?.language, "hi")
        XCTAssertEqual(pages[2].transcriptRuns.first { $0.text == "Come back tomorrow." }?.language, "en")
        XCTAssertEqual(pages[0].transcriptRuns.last?.language, "en")
        XCTAssertEqual(book.pages(in: "en").map(\.id), pages.map(\.id))
        XCTAssertEqual(book.webURL(page: 2, language: "hi").absoluteString, canonical + "?p=2&lang=hi")
    }

    func testUnavailablePagesAndFallbackWhenNoCover() throws {
        let link = try XCTUnwrap(PublishedComicLink(canonical + "?p=2&lang=de"))
        let data = try bookFixture("bilingual-book") { root in
            var doc = root["doc"] as! [String: Any]
            doc["cover"] = ["render": ["status": "none"]]
            var pages = doc["pages"] as! [[String: Any]]
            pages[1]["n"] = 3
            doc["pages"] = pages + [["id": "undrawn", "n": 2, "render": ["status": "none"]]]
            root["doc"] = doc
        }
        let book = try PublishedBook(data: data, for: link)
        let pages = book.pages(in: "en")
        XCTAssertEqual(pages.map(\.number), [1, 3])
        XCTAssertEqual(pages[book.initialPage(in: pages)].number, 1)
        XCTAssertEqual(book.selectedLanguage, book.defaultLanguage)
        XCTAssertEqual(book.index(for: 0, in: pages), 0)
        XCTAssertEqual(book.index(for: 500, in: pages), 1)
    }

    func testSimplePagesAndSupportedDesignsCanMixWithUnsupportedPages() throws {
        let link = try XCTUnwrap(PublishedComicLink(canonical))
        let data = try bookFixture("bilingual-book") { root in
            var doc = root["doc"] as! [String: Any]
            doc["pageDesign"] = ["id": "story_under", "paper": "kraft", "frames": "rough"]
            root["doc"] = doc
        }
        let book = try PublishedBook(data: data, for: link)
        let pages = book.pages(in: "hi")
        XCTAssertFalse(pages[0].needsWebRenderer)
        XCTAssertNil(pages[0].storyPlate)
        XCTAssertTrue(pages[1].needsWebRenderer) // Still has a speech balloon and a sound effect.
        XCTAssertNil(pages[1].storyPlate)
        XCTAssertFalse(pages[2].needsWebRenderer) // Only captions sit below the flat illustration.
        let plate = try XCTUnwrap(pages[2].storyPlate)
        XCTAssertEqual(plate.paper, .kraft)
        XCTAssertEqual(plate.captions.map(\.text), ["कहानी पूरी हुई।", "Come back tomorrow."])
        XCTAssertEqual(plate.captions.map(\.language), ["hi", "en"])
        XCTAssertEqual(plate.folio, .right) // Second page, after a standalone cover in an RTL book.
        XCTAssertTrue(book.needsWebRenderer)
        for id in ["classic", "story_under", "editorial"] {
            let data = try bookFixture("bilingual-book") { root in
                var doc = root["doc"] as! [String: Any]
                var format = doc["format"] as! [String: Any]
                format["lettering"] = "in_art"
                doc["format"] = format
                doc["pageDesign"] = ["id": id]
                root["doc"] = doc
            }
            let flat = try PublishedBook(data: data, for: link)
            XCTAssertEqual(flat.needsWebRenderer, id == "editorial")
        }
    }

    func testRejectsForeignOrMisaddressedAssetsAndPrivateVisibility() throws {
        let link = try XCTUnwrap(PublishedComicLink(canonical))
        let path = "pub/K1234567890abcdefghijk/cover-0123456789ab.webp"
        let storage = "https://bdjfmxfmhqhzvgrhbbzm.supabase.co/storage/v1/object/public/comic-assets/"
        for value in ["https://example.com/" + path, storage + path + "?token=example",
                      storage + "pub/K1234567890abcdefghijk/another.webp"] {
            let data = try bookFixture("bilingual-book") { root in
                var urls = root["urls"] as! [String: String]
                urls[path] = value
                root["urls"] = urls
            }
            XCTAssertThrowsError(try PublishedBook(data: data, for: link))
        }
        let privateData = try bookFixture("bilingual-book") { root in
            var publication = root["publication"] as! [String: Any]
            publication["visibility"] = "private"
            root["publication"] = publication
        }
        XCTAssertThrowsError(try PublishedBook(data: privateData, for: link))
    }

    func testWithheldPageDoesNotRequestImageAndEmbedHonorsAuthorSetting() throws {
        let data = try bookFixture("bilingual-book") { root in
            var doc = root["doc"] as! [String: Any]
            var pages = doc["pages"] as! [[String: Any]]
            pages[0]["render"] = ["withheld": "safety", "asset": ["path": "private/art"]]
            doc["pages"] = pages
            root["doc"] = doc
            var pub = root["publication"] as! [String: Any]
            pub["allowEmbed"] = false
            root["publication"] = pub
        }
        let book = try PublishedBook(data: data, for: XCTUnwrap(PublishedComicLink(canonical)))
        let page = try XCTUnwrap(book.pages(in: "en").first { $0.number == 1 })
        XCTAssertTrue(page.isWithheld)
        XCTAssertNil(page.imageURL)
        let embed = try XCTUnwrap(PublishedComicLink(canonical + "/embed"))
        XCTAssertTrue(embed.isEmbed)
        XCTAssertThrowsError(try PublishedBook(data: data, for: embed))
    }

    private func response(_ status: Int, endpoint: URL) throws -> HTTPURLResponse {
        try XCTUnwrap(HTTPURLResponse(url: endpoint, statusCode: status, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "application/json; charset=utf-8"]))
    }
}
