import XCTest
@testable import ComicKit

final class RecapPageTests: XCTestCase {
    func testTheStorySoFarIsOneParagraph() throws {
        let page = try XCTUnwrap(RecapPage(isOn: true, text: "  The lamp\n began  to hum. "))
        XCTAssertEqual(page.text, "The lamp began to hum.")
    }

    func testWhenThereIsNoSuchPage() {
        for (isOn, text) in [(false, "The lamp began to hum."), (nil, "The lamp began to hum."), (true, nil), (true, " \n")] as [(Bool?, String?)] {
            XCTAssertNil(RecapPage(isOn: isOn, text: text))
        }
    }

    func testItsPlaceIsItsOwn() {
        XCTAssertLessThan(RecapPage.place, 0, "no page of the story has it")
        XCTAssertNotEqual(RecapPage.place, CastPage.place)
        XCTAssertNotEqual(RecapPage.id, CastPage.id)
    }
}
