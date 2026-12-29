import XCTest
@testable import ComicKit

final class ListPlaceTests: XCTestCase {
    func testAPlaceComesBackToItsOwner() {
        let saved = ListPlace.saved("night-train", for: "mira")
        XCTAssertEqual(ListPlace<String>.item(from: saved, for: "mira"), "night-train")
        XCTAssertNil(ListPlace<String>.item(from: saved, for: "jun"))
        XCTAssertNil(ListPlace<String>.item(from: saved, for: ""))
    }

    func testTheTopIsNothing() {
        XCTAssertEqual(ListPlace<String>.saved(nil, for: "mira"), "")
        XCTAssertNil(ListPlace<String>.item(from: "", for: "mira"))
        XCTAssertNil(ListPlace<String>.item(from: "120.5", for: "mira"))
    }

    func testAShelfIsAPlaceToo() {
        for shelf in [LibraryShelf.Kind.originals, .series("AbCdEfGhIjKlMnOp1"), .style("Ink & wash")] {
            let saved = ListPlace.saved(shelf, for: "")
            XCTAssertEqual(ListPlace<LibraryShelf.Kind>.item(from: saved, for: ""), shelf)
        }
    }
}
