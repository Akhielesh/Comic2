import Foundation
import XCTest
@testable import ComicKit

final class ComicWindowTests: XCTestCase {
    private let comic = "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP"

    private func url(_ text: String) throws -> URL {
        try XCTUnwrap(URL(string: text), text)
    }

    func testAWindowStartsOnItsComicOnce() throws {
        let window = try XCTUnwrap(ComicWindow(comic: try url(comic)))
        XCTAssertEqual(ComicWindow.opening(of: window, hasOpenedBefore: false, saved: nil), .reader(try url(comic)))
        XCTAssertNil(ComicWindow.opening(of: window, hasOpenedBefore: true, saved: nil),
                     "A comic that was closed stays closed.")
        XCTAssertEqual(ComicWindow.opening(of: window, hasOpenedBefore: true, saved: .workspace), .workspace,
                       "The window comes back where it was left, not at the comic it started on.")
    }

    func testAnyOtherWindowComesBackAsItWasLeft() throws {
        let other = PresentationRoute.reader(try url("https://comics.dreamstreamstudio.ai/c/DSOriginalBird001"))
        for saved in [nil, .workspace, other] {
            for hasOpenedBefore in [false, true] {
                XCTAssertEqual(ComicWindow.opening(of: nil, hasOpenedBefore: hasOpenedBefore, saved: saved), saved)
            }
        }
    }

    func testAskingTwiceMakesTwoWindows() throws {
        let link = try url(comic)
        XCTAssertNotEqual(ComicWindow(comic: link), ComicWindow(comic: link))
        let id = UUID()
        XCTAssertEqual(ComicWindow(comic: link, id: id), ComicWindow(comic: link, id: id))
    }

    func testOnlyAPublicComicOpensAWindow() throws {
        for text in ["https://evil.example/c/Ab3dEf6hIj9kLm2nP", "http://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP",
                     "https://comics.dreamstreamstudio.ai/?view=studio", "https://comics.dreamstreamstudio.ai/c/short"] {
            XCTAssertNil(ComicWindow(comic: try url(text)), text)
        }
        let window = try XCTUnwrap(ComicWindow(comic: try url(comic + "?p=7&lang=hi")))
        XCTAssertEqual(window.route, .reader(try url(comic + "?lang=hi")),
                       "The edition stays; the page is the one kept on this device.")
    }

    func testTheKeptValueIsCheckedAgain() throws {
        let window = try XCTUnwrap(ComicWindow(comic: try url(comic)))
        let kept = try JSONEncoder().encode(window)
        XCTAssertEqual(try JSONDecoder().decode(ComicWindow.self, from: kept), window)
        let changed = Data(#"{"id":"\#(window.id.uuidString)","link":"https://evil.example/c/Ab3dEf6hIj9kLm2nP"}"#.utf8)
        XCTAssertNil(try JSONDecoder().decode(ComicWindow.self, from: changed).route)
    }
}
