import Foundation
import XCTest
@testable import ComicKit

/// "Read in Hindi": when it is offered, and the look at one page that leaves the person's place alone.
final class EditionOfferTests: XCTestCase {
    private func offered(_ preferred: [String], _ editions: [String] = ["en", "hi"], original: String = "en",
                         hasPlace: Bool = false) -> String? {
        EditionOffer(preferred: preferred, editions: editions, original: original, hasPlace: hasPlace)?.edition
    }

    func testTheReadersOwnLanguageIsOffered() {
        XCTAssertEqual(offered(["hi-IN", "en-IN"]), "hi")
        XCTAssertEqual(offered(["ta-IN", "hi-IN", "en"]), "hi", "The first of their languages that the comic has.")
        XCTAssertEqual(offered(["en-GB", "hi"], ["hi", "en-US"], original: "hi"), "en-US")
        let offer = EditionOffer(preferred: ["hi"], editions: ["en", "hi"], original: "en", hasPlace: false)
        XCTAssertEqual(offer?.original, "en")
    }

    func testNothingIsAskedInVain() {
        XCTAssertNil(offered(["en-US"]))
        XCTAssertNil(offered(["en-IN", "hi-IN"]), "They read the original first.")
        XCTAssertNil(offered(["fr-FR"]))
        XCTAssertNil(offered([]))
        XCTAssertNil(offered(["hi-IN"], ["en"]))
        XCTAssertNil(offered(["hi-IN"], hasPlace: true), "The comic was opened here before.")
    }

    func testWritingSystemsStayApart() {
        XCTAssertEqual(offered(["zh-Hant-HK"], ["en", "zh-CN", "zh-TW"]), "zh-TW")
        XCTAssertEqual(offered(["zh-Hans-SG"], ["en", "zh-TW", "zh-CN"]), "zh-CN")
        XCTAssertNil(offered(["zh-Hant-TW"], ["en", "zh-CN"]))
        XCTAssertNil(offered(["pa-Arab-PK"], ["en", "pa"]))
        XCTAssertEqual(EditionTag.match("pt-BR", in: ["en", "pt"]), "pt")
        XCTAssertNil(EditionTag.match(nil, in: ["en"]))
        XCTAssertNil(EditionTag.match("de", in: ["en"]))
    }

    func testAGlanceIsMarkedAndNeverLeavesTheApp() throws {
        let comic = try XCTUnwrap(DreamStreamHosts.publicComicLink("Ab3dEf6hIj9kLm2nP"))
        let glance = ReadingGlance.link(to: comic, page: 3)
        XCTAssertTrue(ReadingGlance.isGlance(glance))
        XCTAssertEqual(URLComponents(url: glance, resolvingAgainstBaseURL: false)?.queryItems,
                       [URLQueryItem(name: "p", value: "3")])
        XCTAssertFalse(ReadingGlance.isGlance(comic))
        XCTAssertFalse(ReadingGlance.isGlance(nil))
        // The reader brought back after the app was ended opens the comic at the kept place.
        XCTAssertEqual(PresentationRoute.readerRoute(for: glance), .reader(comic))
    }
}
