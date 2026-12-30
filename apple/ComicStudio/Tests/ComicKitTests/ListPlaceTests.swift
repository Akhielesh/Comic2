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

    /// What the version before wrote still reads, and a shelf this one does not know is no place at all, as the offline
    /// shelf is for the versions before it.
    func testAShelfReadsAcrossVersions() throws {
        let before = [#"{"continueReading":{}}"#: LibraryShelf.Kind.continueReading, #"{"originals":{}}"#: .originals,
                      #"{"series":{"_0":"AbCdEfGhIjKlMnOp1"}}"#: .series("AbCdEfGhIjKlMnOp1")]
        for (saved, shelf) in before {
            XCTAssertEqual(try JSONDecoder().decode(LibraryShelf.Kind.self, from: Data(saved.utf8)), shelf)
        }
        XCTAssertEqual(String(decoding: try JSONEncoder().encode(LibraryShelf.Kind.offline), as: UTF8.self),
                       #"{"offline":{}}"#)
        XCTAssertThrowsError(try JSONDecoder().decode(LibraryShelf.Kind.self, from: Data(#"{"later":{}}"#.utf8)))
        XCTAssertNil(ListPlace<LibraryShelf.Kind>.item(from: #"{"owner":"","item":{"later":{}}}"#, for: ""))
    }
}
