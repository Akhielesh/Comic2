import Foundation
import XCTest
@testable import ComicKit

final class DreamStreamHostsTests: XCTestCase {
    func testTheHostsTheAppTalksTo() {
        XCTAssertEqual(DreamStreamHosts.api.absoluteString, "https://dreamstreamstudio.ai/api")
        XCTAssertEqual(DreamStreamHosts.comics.host, DreamStreamHosts.comicsHost)
        XCTAssertEqual(DreamStreamHosts.comicsHost, "comics.dreamstreamstudio.ai")
        XCTAssertEqual(DreamStreamHosts.appCallbackScheme, "ai.dreamstreamstudio.comicstudio")
        XCTAssertEqual(ComicCatalogAPI.origin.scheme, "https")
        XCTAssertEqual(ComicCatalogAPI.origin.host, "bdjfmxfmhqhzvgrhbbzm.supabase.co")
        // The public anonymous key is a JWT whose role is anon; a service key must never ship in the app.
        let payload = ComicCatalogAPI.anonymousKey.split(separator: ".")[1]
        var base64 = payload.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        base64 += String(repeating: "=", count: (4 - base64.count % 4) % 4)
        let claims = Data(base64Encoded: base64).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        XCTAssertEqual(claims?["role"] as? String, "anon")
    }

    func testAPIURLsKeepEveryPartInsideItsSegment() {
        XCTAssertEqual(DreamStreamHosts.apiURL("comic/public/discover/shelves").absoluteString,
                       "https://dreamstreamstudio.ai/api/comic/public/discover/shelves")
        XCTAssertEqual(DreamStreamHosts.apiURL("/auth/apple/status/").absoluteString,
                       "https://dreamstreamstudio.ai/api/auth/apple/status")
        XCTAssertEqual(DreamStreamHosts.apiURL("").absoluteString, "https://dreamstreamstudio.ai/api")
        XCTAssertEqual(DreamStreamHosts.apiURL("comic/../../admin/./x").absoluteString,
                       "https://dreamstreamstudio.ai/api/comic/admin/x")
        XCTAssertEqual(DreamStreamHosts.apiURL("comic/a b?c#d").absoluteString,
                       "https://dreamstreamstudio.ai/api/comic/a%20b%3Fc%23d")
    }

    func testQueryValuesAreEncodedStrictly() throws {
        let url = DreamStreamHosts.apiURL("comic/public/discover", query: [
            URLQueryItem(name: "q", value: "a+b & c=d/é"),
            URLQueryItem(name: "sort", value: "new"),
            URLQueryItem(name: "week", value: nil)
        ])
        XCTAssertEqual(url.absoluteString,
                       "https://dreamstreamstudio.ai/api/comic/public/discover?q=a%2Bb%20%26%20c%3Dd%2F%C3%A9&sort=new&week")
        let items = try XCTUnwrap(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems)
        XCTAssertEqual(items.map(\.name), ["q", "sort", "week"])
        XCTAssertEqual(items.first?.value, "a+b & c=d/é")
        XCTAssertNil(items.last?.value)
    }
}
