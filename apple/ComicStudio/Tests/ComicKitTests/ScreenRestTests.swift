import XCTest
@testable import ComicKit

/// How long an open comic keeps the screen lit, minute by minute on a clock of the test's own.
final class ScreenRestTests: XCTestCase {
    private let minute = 60.0

    private func open(at now: Double = 0) -> ScreenRest {
        var rest = ScreenRest(now: now)
        rest.isWanted(true, at: now)
        return rest
    }

    func testTenMinutesAfterTheLastTouchTheScreenMayRest() {
        var rest = open()
        XCTAssertTrue(rest.holds(at: 0))
        XCTAssertTrue(rest.holds(at: 9 * minute))
        XCTAssertFalse(rest.holds(at: 10 * minute))
        rest.sign(at: 9 * minute)
        XCTAssertTrue(rest.holds(at: 18 * minute), "Every touch begins the ten minutes again.")
        XCTAssertFalse(rest.holds(at: 19 * minute))
    }

    func testTheVoiceKeepsItOnHoweverLongItReads() {
        var rest = open()
        rest.reads(true)
        XCTAssertTrue(rest.holds(at: 300 * minute))
        XCTAssertNil(rest.wait(from: 300 * minute), "Nothing to wait for while it plays.")
    }

    /// The sleep timer, the end of the book and a call that nobody comes back from.
    func testWhenTheVoiceStopsLongAfterTheLastSignItLetsGoAtOnce() {
        var rest = open()
        rest.reads(true)
        for page in 1...40 { rest.turned(by: .narration, at: Double(page) * minute) }
        rest.reads(false)
        XCTAssertFalse(rest.holds(at: 40 * minute))
        XCTAssertNil(rest.wait(from: 40 * minute))
    }

    func testAPauseByHandHasItsTenMinutes() {
        var rest = open()
        rest.reads(true)
        rest.sign(at: 40 * minute)
        rest.reads(false)
        XCTAssertTrue(rest.holds(at: 49 * minute))
        XCTAssertFalse(rest.holds(at: 50 * minute))
    }

    func testOnlyAPageTheVoiceTurnsIsNoSign() {
        for source in ReaderTurnSource.allCases {
            var rest = open()
            rest.turned(by: source, at: 9 * minute)
            XCTAssertEqual(rest.holds(at: 15 * minute), source != .narration, "\(source)")
        }
    }

    /// VoiceOver moves to the new page by itself then.
    func testTheFocusCountsUnlessTheVoiceHasJustTurnedThePage() {
        var rest = open()
        rest.turned(by: .narration, at: 9 * minute)
        rest.focusMoved(at: 9 * minute + 1)
        XCTAssertFalse(rest.holds(at: 11 * minute))
        rest.focusMoved(at: 9 * minute + 3)
        XCTAssertTrue(rest.holds(at: 11 * minute))
    }

    func testASignAfterTheRestBringsItBack() {
        var rest = open()
        XCTAssertFalse(rest.holds(at: 30 * minute))
        rest.sign(at: 30 * minute)
        XCTAssertTrue(rest.holds(at: 30 * minute))
        XCTAssertEqual(rest.wait(from: 30 * minute), ScreenRest.quiet)
    }

    func testComingBackToTheAppIsASign() {
        var rest = open()
        rest.isWanted(false, at: minute)
        XCTAssertFalse(rest.holds(at: minute), "Away from the comic the screen is the system's.")
        rest.isWanted(true, at: 60 * minute)
        XCTAssertTrue(rest.holds(at: 69 * minute))
        rest.isWanted(true, at: 69 * minute)
        XCTAssertFalse(rest.holds(at: 70 * minute), "Hearing the same again is none.")
    }

    func testSwitchedOffItNeverHoldsTheScreen() {
        var rest = ScreenRest(now: 0)
        rest.sign(at: 1)
        rest.reads(true)
        rest.turned(by: .swipe, at: 2)
        rest.focusMoved(at: 3)
        XCTAssertFalse(rest.holds(at: 4))
        XCTAssertNil(rest.wait(from: 4))
    }

    /// One wait, which looks again when it ends: a touch meanwhile does not have to start another.
    func testTheWaitLeadsToTheMomentItLetsGo() throws {
        var rest = open()
        var now = 0.0
        XCTAssertEqual(rest.wait(from: now), ScreenRest.quiet)
        rest.sign(at: 4 * minute)
        now += try XCTUnwrap(rest.wait(from: now))
        XCTAssertEqual(now, 14 * minute)
        XCTAssertFalse(rest.holds(at: now))
        XCTAssertNil(rest.wait(from: now))
    }

    func testTheSwitchSaysWhatItDoes() {
        XCTAssertEqual(ScreenRest.quiet, 10 * minute)
        XCTAssertTrue(ScreenRest.words.contains("ten quiet minutes"))
    }
}
