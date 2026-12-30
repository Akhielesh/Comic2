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
            ("the controls stay", { $0.controlsStay = true }),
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

    // MARK: Reader settings

    private func rows(_ manner: ReadingManner, hasHinge: Bool = false, hasVoices: Bool = true) -> ReaderSettingRows {
        ReaderSettingRows(manner, hasHinge: hasHinge, hasVoices: hasVoices)
    }

    func testAVerticalComicIsAColumnUnlessItIsTurnedOneByOne() {
        XCTAssertEqual(ReadingManner(kind: "webtoon", turnsOneByOne: false), .column)
        XCTAssertEqual(ReadingManner(kind: "webtoon", turnsOneByOne: true), .pages, "with VoiceOver or Switch Control")
        for kind in ["comic", "strip", "something new", nil] {
            XCTAssertEqual(ReadingManner(kind: kind, turnsOneByOne: false), .pages)
        }
    }

    func testTheSettingsHaveTheirGroups() {
        let shown = rows(.pages)
        XCTAssertEqual(shown.page, [.pageTurn, .background, .keepsScreenOn, .keepsButtons])
        XCTAssertEqual(shown.readToMe, [.speed, .voice])
        XCTAssertEqual(shown.whileItReads, [.skipsSoundEffects, .followsPanels])
        XCTAssertNil(shown.noTurns)
        XCTAssertEqual(rows(.pages, hasVoices: false).readToMe, [.speed])
        XCTAssertEqual(rows(.pages, hasHinge: true).page.prefix(2), [.pageTurn, .foldToTurn])
    }

    func testAComicThatScrollsHasNoPageTurnAndSaysWhy() {
        let shown = rows(.column)
        XCTAssertEqual(shown.page, [.background, .keepsScreenOn, .keepsButtons])
        XCTAssertEqual(shown.noTurns, "This comic scrolls, so there are no pages to turn.")
        XCTAssertEqual(rows(ReadingManner(kind: "webtoon", turnsOneByOne: true)), rows(.pages),
                       "With VoiceOver its pages turn, so the choice is there.")
        XCTAssertEqual(rows(.everyComic), rows(.pages), "Account always has it.")
    }

    func testEveryRowHasOneGroup() {
        let shown = rows(.pages, hasHinge: true)
        XCTAssertEqual(shown.page + shown.readToMe + shown.whileItReads, ReaderSettingRows.Row.allCases)
    }

    // MARK: How to turn and zoom

    private func gestures(_ manner: ReadingManner, usesVoiceOver: Bool = false, buttonsStay: Bool = false,
                          hasKeyboard: Bool = false) -> [[ReaderGesture]] {
        ReaderGestureGroup.all(manner, usesVoiceOver: usesVoiceOver, buttonsStay: buttonsStay, hasKeyboard: hasKeyboard)
            .map(\.gestures)
    }

    func testTheGesturesAreThoseOfTheComic() {
        let pages: [ReaderGesture] = [.turn, .middleTap, .panel, .pinch, .pageNumber]
        let column: [ReaderGesture] = [.scroll, .sideTap, .middleTap, .zoom, .clock]
        XCTAssertEqual(gestures(.pages), [pages])
        XCTAssertEqual(gestures(.column), [column])
        XCTAssertEqual(gestures(.everyComic), [pages, column])
        XCTAssertEqual(ReaderGestureGroup.all(.everyComic, usesVoiceOver: false, buttonsStay: false, hasKeyboard: true)
            .map(\.title), ["Comics with pages", "Comics that scroll", "With a keyboard"])
    }

    func testWithVoiceOverTheyAreVoiceOversOwn() {
        for manner in ReadingManner.allCases {
            XCTAssertEqual(gestures(manner, usesVoiceOver: true), [[.threeFingers, .twoFingers, .rotor]])
        }
    }

    func testAKeyboardAddsItsKeys() {
        XCTAssertEqual(gestures(.pages, hasKeyboard: true).last, [.arrowKeys, .spaceKey, .homeAndEndKeys])
        XCTAssertEqual(gestures(.column, hasKeyboard: true).last, [.arrowKeys, .scrollKeys, .spaceKey, .homeAndEndKeys])
        XCTAssertEqual(gestures(.pages, usesVoiceOver: true, hasKeyboard: true).count, 2)
    }

    func testNothingIsSaidOfTheMiddleWhereATapThereDoesNothing() {
        for manner in ReadingManner.allCases {
            XCTAssertFalse(gestures(manner, buttonsStay: true).joined().contains(.middleTap))
        }
    }

    func testEveryGestureIsOneSentence() {
        for gesture in ReaderGesture.allCases {
            XCTAssertTrue(gesture.words.hasSuffix("."))
            XCTAssertEqual(gesture.words.filter { $0 == "." }.count, 1, gesture.words)
        }
        XCTAssertEqual(Set(ReaderGesture.allCases.map(\.words)).count, ReaderGesture.allCases.count)
    }

    // MARK: Buttons that stay

    /// ReaderPages gives a column the room between the bars then: the upper one belongs to the screen's top, the lower one
    /// to what is covered.
    func testBetweenBarsThatStayNoStripOfAColumnGoesUnread() {
        for (height, top, bottom) in [(852.0, 103.0, 79.0), (667, 64, 45), (393, 44, 66), (852, 103, 190)] {
            let screen = ColumnPlan.Screen(width: 375, height: height, top: top, left: 0, room: 375, scale: 3)
            let plan = ColumnPlan(screen: screen, pages: Array(repeating: ColumnPlan.Page(aspect: 0.3), count: 3))
            var offset = plan.offset(of: ReaderPosition(page: 0))
            XCTAssertEqual(plan.top(of: 0) - offset, top, "The first page begins under the bar.")
            for _ in 0..<3 {
                let next = plan.offset(after: .screen, from: offset, covered: bottom)
                XCTAssertGreaterThan(next, offset)
                XCTAssertLessThan(next + top, offset + height - bottom, "What stood lowest is still there, below the bar.")
                offset = next
            }
            let second = plan.offset(of: ReaderPosition(page: 1))
            XCTAssertEqual(plan.top(of: 1) - second, top, accuracy: 0.001, "So does any other page that is asked for.")
        }
    }

    func testTheSpotBeingReadStaysWhenTheBarsBeginToStay() {
        func plan(top: Double) -> ColumnPlan {
            ColumnPlan(screen: ColumnPlan.Screen(width: 393, height: 852, top: top, left: 0, room: 393, scale: 3),
                       pages: Array(repeating: ColumnPlan.Page(aspect: 0.3), count: 3))
        }
        let before = plan(top: 59), after = plan(top: 103)
        let offset = before.top(of: 1) + 400
        let moved = after.offset(of: before.spot(at: offset))
        XCTAssertEqual(before.row(at: offset + 59), after.row(at: moved + 103))
        XCTAssertEqual(offset + 59 - before.top(of: 1), moved + 103 - after.top(of: 1), accuracy: 0.001)
        let back = before.offset(of: after.spot(at: moved, covered: 79))
        XCTAssertEqual(back, offset, accuracy: 0.001, "And when they no longer do.")
    }
}
