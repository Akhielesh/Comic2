import XCTest
@testable import ComicKit

/// Which shelves of the Library ask for their covers.
final class NearShelvesTests: XCTestCase {
    func testAShelfIsNearWithinTwoScreensAboveAndBelow() {
        func isNear(_ top: Double, _ height: Double = 300) -> Bool {
            NearShelves.isNear(top: top, bottom: top + height, screen: 800)
        }
        XCTAssertTrue(isNear(100), "on screen")
        XCTAssertTrue(isNear(-150), "half gone")
        XCTAssertTrue(isNear(900), "just below")
        XCTAssertTrue(isNear(2_400), "two screens below the lower edge")
        XCTAssertFalse(isNear(2_401))
        XCTAssertTrue(isNear(-1_900), "two screens above the upper edge")
        XCTAssertFalse(isNear(-1_901))
        XCTAssertTrue(isNear(-3_000, 9_000), "taller than all of it")
    }

    func testNothingIsNearBeforeThePageHasAHeight() {
        XCTAssertFalse(NearShelves.isNear(top: 0, bottom: 300, screen: 0))
    }

    func testAShelfThatWasNearStaysSo() {
        var shelf = NearShelves()
        XCTAssertFalse(shelf.isNear)
        shelf.moved(isNear: false)
        XCTAssertFalse(shelf.isNear)
        shelf.moved(isNear: true)
        shelf.moved(isNear: false)
        XCTAssertTrue(shelf.isNear)
    }
}
