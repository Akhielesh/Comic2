import Foundation
import XCTest
@testable import PublishedComicContract

final class PublishedStoryPlateTests: XCTestCase {
    private func design(_ json: String) throws -> PublishedStoryDesign {
        try JSONDecoder().decode(PublishedStoryDesign.self, from: Data(json.utf8))
    }

    func testHindiWordsAndKraftPaper() throws {
        let design = try design(#"{"id":"story_under","paper":"kraft","frames":"rough"}"#)
        let translated = try XCTUnwrap(PublishedStoryCaption(source: "At dawn.", translation: " भोर में। ",
            noTranslate: false, sourceLanguage: "en", editionLanguage: "hi"))
        let original = try XCTUnwrap(PublishedStoryCaption(source: "Once upon a time", translation: "unused",
            noTranslate: true, sourceLanguage: "en", editionLanguage: "hi"))
        let plate = try XCTUnwrap(design.plate(title: "सवेरा", chapter: "एक", page: 3, outerRight: true,
            language: "hi", letteringInArt: false, captions: [translated, original]))
        XCTAssertEqual(plate.paper.rgb, 0xeadfca)
        XCTAssertEqual(plate.header, "सवेरा  ·  एक")
        XCTAssertEqual(plate.folio, .right)
        XCTAssertEqual(plate.captions.map(\.text), ["भोर में।", "Once upon a time"])
        XCTAssertEqual(plate.captions.map(\.language), ["hi", "en"])
        XCTAssertTrue(plate.showsBand)
    }

    func testBakedTextStaysInArtAndUnsupportedDesignIsHandedToWeb() throws {
        let simple = try design(#"{"id":"story_under","head":"none","folio":"center"}"#)
        let absentTranslation = try XCTUnwrap(PublishedStoryCaption(source: "Original.", translation: nil,
            noTranslate: false, sourceLanguage: "en", editionLanguage: "hi"))
        XCTAssertEqual(absentTranslation.language, "en")
        XCTAssertNil(PublishedStoryCaption(source: "Original.", translation: "",
            noTranslate: false, sourceLanguage: "en", editionLanguage: "hi"))
        let plate = try XCTUnwrap(simple.plate(title: "Demo", chapter: nil, page: 1, outerRight: false,
            language: "en", letteringInArt: true, captions: [absentTranslation]))
        XCTAssertEqual(plate.paper, .cream)
        XCTAssertFalse(plate.showsBand)
        XCTAssertTrue(plate.captions.isEmpty)
        XCTAssertTrue(plate.header.isEmpty)
        XCTAssertEqual(plate.folio, .center)
        XCTAssertFalse(plate.showsRule)

        for json in [
            #"{"id":"picturebook"}"#, #"{"id":"story_under","paper":"url(https://example.org/pattern)"}"#,
            #"{"id":"story_under","grain":true}"#, #"{"id":"story_under","words":"tagged_strips"}"#,
            #"{"id":"story_under","type":"editorial"}"#
        ] {
            XCTAssertFalse(try design(json).supportsNativeStoryPlate)
        }
    }
}
