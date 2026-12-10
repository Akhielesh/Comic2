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
        for (status, expected) in [(404, PublishedComicError.inactive), (429, .rateLimited), (503, .unavailable), (403, .unavailable), (200, .unavailable)] {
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

    private func response(_ status: Int, endpoint: URL) throws -> HTTPURLResponse {
        try XCTUnwrap(HTTPURLResponse(url: endpoint, statusCode: status, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "application/json; charset=utf-8"]))
    }
}
