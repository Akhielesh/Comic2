import XCTest
@testable import ComicKit

/// The page goes to the panel Read to me is reading, and only when the panel is out of sight.
final class PanelScrollTests: XCTestCase {
    /// An iPhone SE with a long page, the bars over its top and bottom.
    private func offset(_ panel: ClosedRange<Double>, from current: Double, page: Double = 2_000) -> Double? {
        PanelScroll.offset(panel: panel, current: current, screen: 667, above: 72, below: 200, page: page)
    }

    func testAPanelInSightLeavesThePageStill() {
        XCTAssertNil(offset(80...400, from: 0))
        XCTAssertNil(offset(600...900, from: 500))
        XCTAssertNil(offset(100...660, from: 0, page: 667), "a page that fits never scrolls")
    }

    func testAPanelUnderABarOrOffTheScreenComesToTheMiddle() {
        // 395 points are free, so a panel of 295 leaves 50 above it.
        XCTAssertEqual(offset(300...595, from: 0), 178, "it was partly under the bottom bar")
        XCTAssertEqual(offset(800...1_095, from: 0), 678)
        XCTAssertEqual(offset(800...1_095, from: 1_300), 678, "back up to a panel above")
    }

    func testAPanelTallerThanTheRoomStartsAtItsTop() {
        XCTAssertEqual(offset(700...1_300, from: 0), 628)
        XCTAssertNil(offset(700...1_300, from: 628), "it is there already")
    }

    func testThePageStopsAtItsEnds() {
        XCTAssertEqual(offset(0...200, from: 400), 0)
        XCTAssertEqual(offset(1_800...1_990, from: 400), 1_333)
        XCTAssertNil(offset(1_800...1_990, from: 1_333), "the end of the page is as far as it goes")
    }

    func testBarsThatFillTheScreenMoveNothing() {
        XCTAssertNil(PanelScroll.offset(panel: 300...400, current: 0, screen: 250, above: 72, below: 200, page: 900))
    }
}
