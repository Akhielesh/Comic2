import XCTest
import ReaderInteraction

final class FoldPageTurnTests: XCTestCase {
    private func arm(_ turn: inout FoldPageTurn, angle: Double = 180, start: TimeInterval = 0) {
        XCTAssertFalse(turn.update(angle: angle, at: start, canAdvance: true))
        XCTAssertEqual(turn.confirmationTime, start + 0.25)
        XCTAssertFalse(turn.update(angle: angle, at: start + 0.25, canAdvance: true))
        XCTAssertNil(turn.confirmationTime)
    }

    func testPartialFoldAndReturnFromTwoRestingPostures() {
        for rest in [180.0, 156.0] {
            var turn = FoldPageTurn()
            arm(&turn, angle: rest)
            XCTAssertFalse(turn.update(angle: rest - 10, at: 0.4, canAdvance: true))
            XCTAssertGreaterThan(turn.progress, 0)
            XCTAssertFalse(turn.update(angle: rest - 32, at: 0.6, canAdvance: true))
            XCTAssertEqual(turn.progress, 1)
            XCTAssertFalse(turn.update(angle: rest - 12, at: 0.8, canAdvance: true))
            XCTAssertLessThan(turn.progress, 1)
            XCTAssertTrue(turn.update(angle: rest - 3, at: 1, canAdvance: true))
            XCTAssertEqual(turn.progress, 0)
            XCTAssertEqual(turn.confirmationTime, 1.25)
            XCTAssertFalse(turn.update(angle: rest, at: 1.01, canAdvance: true))
        }
    }

    func testTwoGesturesRequireFreshRestBetweenTurns() {
        var turn = FoldPageTurn()
        arm(&turn)
        XCTAssertFalse(turn.update(angle: 146, at: 0.5, canAdvance: true))
        XCTAssertTrue(turn.update(angle: 180, at: 0.7, canAdvance: true))
        XCTAssertFalse(turn.update(angle: 146, at: 0.75, canAdvance: true))
        XCTAssertFalse(turn.update(angle: 180, at: 0.9, canAdvance: true))
        XCTAssertFalse(turn.update(angle: 180, at: 1.2, canAdvance: true))
        XCTAssertFalse(turn.update(angle: 141, at: 1.4, canAdvance: true))
        XCTAssertTrue(turn.update(angle: 178, at: 1.7, canAdvance: true))
        XCTAssertFalse(turn.update(angle: 178, at: 1.7, canAdvance: true))
    }

    func testClosureOpeningAndJitterNeverTurnAPage() {
        var turn = FoldPageTurn()
        arm(&turn)
        let angles: [Double] = [151, 92, 55, 0, 35, 80, 125, 154, 169, 180, 180, 179, 177, 180, 170, 179]
        for (index, angle) in angles.enumerated() {
            XCTAssertFalse(turn.update(angle: angle, at: 1 + Double(index) * 0.3, canAdvance: true))
        }
        XCTAssertEqual(turn.progress, 0)
    }

    func testOpeningRequiresAStableHoldBeforeTravelCounts() {
        var turn = FoldPageTurn()
        let angles: [Double] = [0, 110, 150, 157, 165, 174, 180, 144, 178]
        for (index, angle) in angles.enumerated() {
            XCTAssertFalse(turn.update(angle: angle, at: Double(index) * 0.1, canAdvance: true))
        }
        XCTAssertEqual(turn.progress, 0)
    }

    func testInvalidSensorDataAndDisabledReaderCancelInFlightTurns() {
        let invalidAngles: [Double?] = [nil, .nan, .infinity, 181, 90, 0]
        for angle in invalidAngles {
            var turn = FoldPageTurn()
            arm(&turn)
            XCTAssertFalse(turn.update(angle: 146, at: 0.5, canAdvance: true))
            XCTAssertFalse(turn.update(angle: angle, at: 0.6, canAdvance: true))
            XCTAssertNil(turn.confirmationTime)
            XCTAssertEqual(turn.progress, 0)
            XCTAssertFalse(turn.update(angle: 180, at: 1, canAdvance: true))
        }
        var turn = FoldPageTurn()
        arm(&turn)
        XCTAssertFalse(turn.update(angle: 146, at: 0.4, canAdvance: true))
        XCTAssertFalse(turn.update(angle: 180, at: 0.8, canAdvance: false))
        XCTAssertEqual(turn.progress, 0)
        XCTAssertNil(turn.confirmationTime)
        XCTAssertFalse(turn.update(angle: 180, at: 1, canAdvance: true))
    }

    func testReaderContextResetCancelsAndRequiresAnotherHold() {
        var turn = FoldPageTurn()
        arm(&turn)
        XCTAssertFalse(turn.update(angle: 140, at: 0.5, canAdvance: true))
        turn.reset() // Reader navigation, layout change, background or gesture opt-out.
        XCTAssertEqual(turn.progress, 0)
        XCTAssertNil(turn.confirmationTime)
        XCTAssertFalse(turn.update(angle: 180, at: 0.8, canAdvance: true))
        XCTAssertFalse(turn.update(angle: 142, at: 0.9, canAdvance: true))
        XCTAssertFalse(turn.update(angle: 180, at: 1.15, canAdvance: true))
    }

    func testVeryFastSpikesExpiredFoldsAndOutOfOrderSamplesDoNotTurn() {
        var turn = FoldPageTurn()
        arm(&turn)
        XCTAssertFalse(turn.update(angle: 140, at: 0.4, canAdvance: true))
        XCTAssertFalse(turn.update(angle: 180, at: 0.41, canAdvance: true))
        XCTAssertFalse(turn.update(angle: 180, at: 1, canAdvance: true))
        XCTAssertFalse(turn.update(angle: 142, at: 1.2, canAdvance: true))
        XCTAssertFalse(turn.update(angle: 180, at: 6, canAdvance: true))
        XCTAssertFalse(turn.update(angle: 180, at: 6.5, canAdvance: true))
        XCTAssertFalse(turn.update(angle: 140, at: 7, canAdvance: true))
        XCTAssertFalse(turn.update(angle: 180, at: 6.9, canAdvance: true))
        XCTAssertFalse(turn.update(angle: 180, at: 8, canAdvance: true))
    }
}
