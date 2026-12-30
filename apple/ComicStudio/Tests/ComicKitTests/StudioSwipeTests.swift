import XCTest
@testable import ComicKit

/// The swipe from the left edge over the Studio.
final class StudioSwipeTests: XCTestCase {
    private let width = 400.0

    func testThePageIsUnderTheFingerAndNeverOffToTheLeft() {
        XCTAssertEqual(StudioSwipe.offset(finger: 120, width: width), 120)
        XCTAssertEqual(StudioSwipe.offset(finger: -30, width: width), 0)
        XCTAssertEqual(StudioSwipe.offset(finger: 460, width: width), 400)
        XCTAssertEqual(StudioSwipe.offset(finger: 10, width: 0), 0)
    }

    func testTheScreenUnderneathArrivesAsThePageLeaves() {
        XCTAssertEqual(StudioSwipe.underlayOffset(page: 0, width: width), -120, accuracy: 0.001)
        XCTAssertEqual(StudioSwipe.underlayOffset(page: 200, width: width), -60, accuracy: 0.001)
        XCTAssertEqual(StudioSwipe.underlayOffset(page: 400, width: width), 0, accuracy: 0.001)
    }

    func testTheShadowFadesWithTheMovement() {
        XCTAssertEqual(StudioSwipe.shade(page: 0, width: width), 1)
        XCTAssertEqual(StudioSwipe.shade(page: 100, width: width), 0.75, accuracy: 0.001)
        XCTAssertEqual(StudioSwipe.shade(page: 400, width: width), 0)
        XCTAssertEqual(StudioSwipe.shade(page: 0, width: 0), 0)
    }

    func testAFingerAtRestLeavesOnlyPastAThird() {
        XCTAssertFalse(StudioSwipe.leaves(page: 100, width: width, velocity: 0))
        XCTAssertFalse(StudioSwipe.leaves(page: 140, width: width, velocity: 0), "35 % is not past it.")
        XCTAssertTrue(StudioSwipe.leaves(page: 141, width: width, velocity: 0))
        XCTAssertTrue(StudioSwipe.leaves(page: 300, width: width, velocity: -100), "Almost still.")
    }

    func testAFlingDecidesByItsDirection() {
        XCTAssertTrue(StudioSwipe.leaves(page: 40, width: width, velocity: 501))
        XCTAssertFalse(StudioSwipe.leaves(page: 40, width: width, velocity: 500))
        XCTAssertFalse(StudioSwipe.leaves(page: 390, width: width, velocity: -101), "Back to the left is back.")
        XCTAssertFalse(StudioSwipe.leaves(page: 40, width: width, velocity: -900))
    }

    func testLeavingKeepsUpWithTheFinger() {
        XCTAssertEqual(StudioSwipe.leaveTime(page: 200, width: width, velocity: 0), 0.25)
        XCTAssertEqual(StudioSwipe.leaveTime(page: 200, width: width, velocity: -50), 0.25)
        XCTAssertEqual(StudioSwipe.leaveTime(page: 200, width: width, velocity: 400), 0.25)
        XCTAssertEqual(StudioSwipe.leaveTime(page: 200, width: width, velocity: 1000), 0.2, accuracy: 0.001)
        XCTAssertEqual(StudioSwipe.leaveTime(page: 390, width: width, velocity: 3000), 0.1)
    }

    func testAStepBackTakesAClearMove() {
        XCTAssertFalse(StudioSwipe.isStepBack(finger: 60, velocity: 0))
        XCTAssertTrue(StudioSwipe.isStepBack(finger: 61, velocity: 0))
        XCTAssertTrue(StudioSwipe.isStepBack(finger: 20, velocity: 501))
        XCTAssertFalse(StudioSwipe.isStepBack(finger: 20, velocity: 500))
        XCTAssertFalse(StudioSwipe.isStepBack(finger: -80, velocity: -900))
    }
}
