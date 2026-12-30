import XCTest
@testable import ComicKit

/// The reader's two tips: which one is next, what is remembered, and when neither may show.
final class ReaderHintsTests: XCTestCase {
    func testTheControlsComeFirstAndTheDoubleTapAnotherTime() {
        var hints = ReaderHints(stored: "")
        XCTAssertEqual(hints.next, .middleTap)
        XCTAssertTrue(hints.know(.middleTap))
        XCTAssertEqual(hints.next, .doubleTap)
        XCTAssertFalse(hints.know(.middleTap), "known already")
        XCTAssertTrue(hints.know(.doubleTap))
        XCTAssertNil(hints.next)
    }

    func testAGestureThePersonUsesIsNotPointedOut() {
        var hints = ReaderHints(stored: "")
        XCTAssertTrue(hints.know(.doubleTap))
        XCTAssertEqual(hints.next, .middleTap)
        XCTAssertTrue(hints.know(.middleTap))
        XCTAssertNil(hints.next)
    }

    func testWhatIsKnownIsRemembered() {
        for known in [[], [.middleTap], [.doubleTap], ReaderHint.allCases] as [[ReaderHint]] {
            var hints = ReaderHints(stored: "")
            for hint in known.reversed() { _ = hints.know(hint) }
            XCTAssertEqual(ReaderHints(stored: hints.stored), hints)
        }
        XCTAssertEqual(ReaderHints(stored: "middleTap laterTip").next, .doubleTap, "a name from another version")
        XCTAssertEqual(ReaderHints(stored: "doubleTap middleTap").stored, "middleTap doubleTap")
    }

    func testOneThingStandsOverTheBottomBar() {
        XCTAssertEqual(ReaderNote(isHidden: true, hasWayBack: true, hasTip: true), .hidden)
        XCTAssertEqual(ReaderNote(isHidden: true, hasWayBack: false, hasTip: false), .hidden)
        XCTAssertEqual(ReaderNote(isHidden: false, hasWayBack: true, hasTip: true), .wayBack)
        XCTAssertEqual(ReaderNote(isHidden: false, hasWayBack: false, hasTip: true), .tip)
        XCTAssertNil(ReaderNote(isHidden: false, hasWayBack: false, hasTip: false))
    }

    func testATipOnlyShowsInACalmMoment() {
        let calm = ReaderHints.Moment(showsControls: true, controlsStay: false, isCovered: false, isReadingAloud: false,
                                      showsArt: true)
        XCTAssertTrue(calm.isCalm)
        let changes: [(String, (inout ReaderHints.Moment) -> Void)] = [
            ("the controls are hidden", { $0.showsControls = false }),
            ("VoiceOver is on", { $0.controlsStay = true }),
            ("a sheet is open", { $0.isCovered = true }),
            ("Read to me is on", { $0.isReadingAloud = true }),
            ("the End card shows", { $0.showsArt = false })
        ]
        for (name, change) in changes {
            var moment = calm
            change(&moment)
            XCTAssertFalse(moment.isCalm, name)
            for hint in ReaderHint.allCases { XCTAssertFalse(moment.suits(hint), name) }
        }
    }

    func testTheDoubleTapIsOnlyPointedOutWhereItDoesSomething() {
        var moment = ReaderHints.Moment(showsControls: true, controlsStay: false, isCovered: false, isReadingAloud: false,
                                        showsArt: true)
        XCTAssertTrue(ReaderHint.allCases.allSatisfy(moment.suits))
        moment.comesCloser = false
        XCTAssertTrue(moment.suits(.middleTap))
        XCTAssertFalse(moment.suits(.doubleTap))
    }
}
