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

    // MARK: A balloon

    /// The same page and phone: 395 points are free, from 72 to 467, and the page ends at 1 333.
    private func reveal(_ balloon: ClosedRange<Double>, from current: Double) -> Double? {
        PanelScroll.reveal(balloon, current: current, screen: 667, above: 72, below: 200, page: 2_000)
    }

    func testABalloonInSightLeavesThePageStill() {
        XCTAssertNil(reveal(80...400, from: 0))
        XCTAssertNil(reveal(72...467, from: 0), "it fills the room exactly")
    }

    func testThePageGoesNoFartherThanTheBalloonNeeds() {
        XCTAssertEqual(reveal(500...560, from: 0), 93, "its foot stands on the lower bar")
        XCTAssertEqual(reveal(1_500...1_560, from: 1_000), 1_093)
        XCTAssertEqual(reveal(700...760, from: 1_000), 628, "back up, its head under the upper bar")
    }

    func testABalloonTallerThanTheRoomStartsAtItsTop() {
        XCTAssertEqual(reveal(700...1_300, from: 0), 628)
        XCTAssertNil(reveal(700...1_300, from: 628))
    }

    func testABalloonAtThePagesOwnEndsTakesThePageToThemAndNotBeyond() {
        XCTAssertEqual(reveal(20...60, from: 300), 0)
        XCTAssertNil(reveal(20...60, from: 0))
        XCTAssertEqual(reveal(1_940...1_980, from: 700), 1_333)
        XCTAssertNil(reveal(1_940...1_980, from: 1_333))
    }

    func testBarsThatFillTheScreenMoveNoBalloon() {
        XCTAssertNil(PanelScroll.reveal(300...400, current: 0, screen: 250, above: 72, below: 200, page: 2_000))
        XCTAssertNil(PanelScroll.reveal(300...400, current: 0, screen: 667, above: 72, below: 200, page: 600),
                     "a page that fits has nowhere to go")
    }
}
