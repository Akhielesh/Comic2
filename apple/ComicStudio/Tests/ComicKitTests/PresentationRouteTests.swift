import Foundation
import XCTest
@testable import ComicKit

final class PresentationRouteTests: XCTestCase {
    private func url(_ text: String) throws -> URL {
        try XCTUnwrap(URL(string: text), text)
    }

    func testAReaderRouteKeepsTheComicAndEditionButNotThePage() throws {
        let route = PresentationRoute.readerRoute(
            for: try url("https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=2&lang=hi"))
        XCTAssertEqual(route, .reader(try url("https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?lang=hi")))
        XCTAssertEqual(PresentationRoute.readerRoute(for: try url("https://COMICS.dreamstreamstudio.ai:443/c/DSOriginalBird001?p=7#top")),
                       .reader(try url("https://comics.dreamstreamstudio.ai/c/DSOriginalBird001")))
        XCTAssertEqual(PresentationRoute.readerRoute(for: try url("https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP/embed")),
                       .reader(try url("https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP/embed")))
    }

    func testOnlyAPublicComicLinkIsARoute() throws {
        let refused = [
            "http://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP",
            "https://dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP",
            "https://evil.example/c/Ab3dEf6hIj9kLm2nP",
            "https://user:pw@comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP",
            "https://comics.dreamstreamstudio.ai:8443/c/Ab3dEf6hIj9kLm2nP",
            "https://comics.dreamstreamstudio.ai/c/short",
            "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP/../../auth",
            "https://comics.dreamstreamstudio.ai/auth/callback?token_hash=abc&type=magiclink",
            "https://comics.dreamstreamstudio.ai/?view=studio",
            "https://comics.dreamstreamstudio.ai/api/comic/public/s/Ab3dEf6hIj9kLm2nP"
        ]
        for text in refused {
            XCTAssertNil(PresentationRoute.readerRoute(for: try url(text)), text)
        }
    }

    func testAMalformedEditionIsDropped() throws {
        let route = PresentationRoute.readerRoute(
            for: try url("https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?lang=%3Cscript%3E&utm=x"))
        XCTAssertEqual(route, .reader(try url("https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP")))
    }

    func testRoutesSurviveARoundTrip() throws {
        let reader = try XCTUnwrap(PresentationRoute.readerRoute(
            for: try url("https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?lang=pt-BR")))
        for route in [PresentationRoute.workspace, reader] {
            XCTAssertEqual(PresentationRoute(restoring: route.encoded()), route)
        }
    }

    func testRestoringChecksTheLinkAgain() {
        let unreadable = [
            Data(),
            Data("nonsense".utf8),
            Data(#"{"kind":"account"}"#.utf8),
            Data(#"{"kind":"reader"}"#.utf8),
            Data(#"{"kind":"workspace","url":"https://comics.dreamstreamstudio.ai/"}"#.utf8),
            Data(#"{"kind":"reader","url":"https://comics.dreamstreamstudio.ai/auth/callback?token_hash=abc"}"#.utf8),
            Data(#"{"kind":"reader","url":"https://evil.example/c/Ab3dEf6hIj9kLm2nP"}"#.utf8),
            Data(repeating: 0x20, count: 4_096)
        ]
        for value in unreadable {
            XCTAssertNil(PresentationRoute(restoring: value), String(decoding: value.prefix(80), as: UTF8.self))
        }
        let stale = Data(#"{"kind":"reader","url":"https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=9"}"#.utf8)
        XCTAssertEqual(PresentationRoute(restoring: stale),
                       .reader(URL(string: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP")!),
                       "A route kept by an older build is normalised again.")
    }
}
