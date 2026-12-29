import XCTest
@testable import ComicKit

/// Taps at the side of the page (EXPERIENCE § 5.2): each turns at once, and only a second one that belongs to the first,
/// on a panel, takes the turn back.
final class EdgeTapsTests: XCTestCase {
    /// How many of these taps, with their times and places, were the second half of a double tap.
    private func doubles(_ taps: [(time: Double, x: Double)], opens: Bool = true) -> [Int] {
        var edge = EdgeTaps()
        var found: [Int] = []
        for (index, tap) in taps.enumerated() {
            let tap = EdgeTaps.Tap(time: 1_000 + tap.time, x: tap.x, y: 400)
            let completes = edge.completes(tap)
            if completes { found.append(index) }
            edge.tapped(tap, opens: opens && !completes)
        }
        return found
    }

    func testASecondTapSoonAfterTheFirstBelongsToIt() {
        XCTAssertEqual(doubles([(0, 370), (0.29, 370)]), [1])
        XCTAssertEqual(doubles([(0, 370), (0.31, 370)]), [])
    }

    func testASecondTapNearTheFirstBelongsToIt() {
        XCTAssertEqual(doubles([(0, 340), (0.2, 379)]), [1])
        XCTAssertEqual(doubles([(0, 340), (0.2, 381)]), [])
        var edge = EdgeTaps()
        edge.tapped(EdgeTaps.Tap(time: 1, x: 350, y: 400), opens: true)
        XCTAssertFalse(edge.completes(EdgeTaps.Tap(time: 1.1, x: 380, y: 430)), "42 points along the straight line")
    }

    func testWithoutAPanelThereEveryTapTurns() {
        XCTAssertEqual(doubles([(0, 370), (0.2, 370)], opens: false), [])
        XCTAssertEqual(doubles([(0, 370), (0.2, 370), (0.4, 370)], opens: false), [])
    }

    func testOneTapIsNeverADouble() {
        XCTAssertEqual(doubles([(0, 370)]), [])
        XCTAssertFalse(EdgeTaps().completes(EdgeTaps.Tap(time: 1, x: 370, y: 400)))
    }

    func testARunOfQuickTapsKeepsTurningPages() {
        // Somebody going through the book, whose taps draw together on the way.
        XCTAssertEqual(doubles([(0, 370), (0.45, 372), (0.7, 368), (0.9, 371), (1.1, 370), (1.7, 370)]), [])
        // After a rest a double tap is one again.
        XCTAssertEqual(doubles([(0, 370), (0.45, 372), (1.06, 370), (1.26, 370)]), [3])
        XCTAssertEqual(doubles([(0, 370), (0.59, 370), (0.79, 370)]), [])
    }

    func testTheTapsAfterADoubleTapAreSingleOnes() {
        XCTAssertEqual(doubles([(0, 370), (0.2, 370), (0.4, 370), (0.6, 370)]), [1])
        XCTAssertEqual(doubles([(0, 370), (0.2, 370), (1, 370), (1.2, 370)]), [1, 3])
    }

    /// What each of these taps on a page from 295 points on its side does, as the pager asks for it.
    private func answers(_ taps: [(time: Double, x: Double)]) -> [String] {
        var edge = EdgeTaps()
        return taps.map { time, x in
            let tap = EdgeTaps.Tap(time: 1_000 + time, x: x, y: 400)
            if edge.completes(tap) {
                edge.tapped(tap, opens: false)
                return "side double"
            }
            if x <= 295 {
                edge.touchedMiddle(tap)
                return "middle"
            }
            if edge.completesInMiddle(tap) { return "middle double" }
            edge.tapped(tap, opens: true)
            return "side"
        }
    }

    func testADoubleTapInTheMiddleMayEndJustOverTheLine() {
        XCTAssertEqual(answers([(0, 290), (0.2, 300)]), ["middle", "middle double"])
        XCTAssertEqual(answers([(0, 290), (0.31, 300)]), ["middle", "side"])
        XCTAssertEqual(answers([(0, 270), (0.2, 311)]), ["middle", "side"])
        XCTAssertEqual(answers([(0, 340), (0.61, 290), (0.8, 300)]), ["side", "middle", "middle double"])
        // The other way over the line it belongs to the side.
        XCTAssertEqual(answers([(0, 300), (0.2, 290)]), ["side", "side double"])
    }

    func testOneTapOverTheLineDoesNotStopARunOfQuickOnes() {
        XCTAssertEqual(answers([(0, 330), (0.4, 330), (0.65, 300), (0.9, 290), (1.15, 300), (1.4, 305), (1.65, 310)]),
                       ["side", "side", "side", "middle", "side", "side", "side"])
        // The one that missed is part of the run, so a longer gap at the side does not end it.
        XCTAssertEqual(answers([(0, 330), (0.35, 300), (0.7, 290), (1.05, 300), (1.3, 305)]),
                       ["side", "side", "middle", "side", "side"])
    }

    func testAThirdTapDoesNotCarryADoubleTapInTheMiddleOn() {
        XCTAssertEqual(answers([(0, 290), (0.2, 300), (0.4, 305)]), ["middle", "middle double", "side"])
    }

    func testATapFromBeforeIsNoSecondOne() {
        var edge = EdgeTaps()
        edge.tapped(EdgeTaps.Tap(time: 5, x: 370, y: 400), opens: true)
        XCTAssertFalse(edge.completes(EdgeTaps.Tap(time: 4.9, x: 370, y: 400)))
        XCTAssertTrue(edge.completes(EdgeTaps.Tap(time: 5, x: 370, y: 400)))
    }
}
