import Foundation
import XCTest
@testable import ComicKit

/// Taps, keys, the scrubber and when the reader's bars show (§ 5.1, § 5.2), in both reading directions.
final class ReaderInputTests: XCTestCase {
    func testTheOuterQuartersTurnAndMirrorForRightToLeft() {
        func zone(_ x: Double, _ rightToLeft: Bool = false) -> ReaderTapZone {
            ReaderTapZone(x: x, width: 400, rightToLeft: rightToLeft)
        }
        XCTAssertEqual(zone(20), .previous)
        XCTAssertEqual(zone(200), .middle)
        XCTAssertEqual(zone(110), .middle)
        XCTAssertEqual(zone(380), .next)
        XCTAssertEqual(zone(20, true), .next)
        XCTAssertEqual(zone(380, true), .previous)
        XCTAssertEqual(ReaderTapZone(x: 10, width: 0, rightToLeft: false), .middle)
    }

    func testKeysFollowTheStoryAndArrowsFollowThePage() {
        let leftToRight = ReaderKey.allCases.map { ReaderMove(key: $0, rightToLeft: false) }
        XCTAssertEqual(leftToRight, [.previous, .next, .next, .previous, .previous, .next, .first, .last])
        let rightToLeft = ReaderKey.allCases.map { ReaderMove(key: $0, rightToLeft: true) }
        XCTAssertEqual(rightToLeft, [.next, .previous, .next, .previous, .previous, .next, .first, .last])
    }

    func testInAColumnSpaceAndThePageKeysScrollAndTheOthersGoToPages() {
        for rightToLeft in [false, true] {
            let turning = ReaderKey.allCases.map { ReaderMove(key: $0, rightToLeft: rightToLeft) }
            let scrolling = ReaderKey.allCases.map { ReaderMove(key: $0, rightToLeft: rightToLeft, scrolls: true) }
            for (index, key) in ReaderKey.allCases.enumerated() {
                switch key {
                case .space, .pageDown: XCTAssertEqual(scrolling[index], .scroll(.screen))
                case .shiftSpace, .pageUp: XCTAssertEqual(scrolling[index], .scroll(.screenBack))
                case .leftArrow, .rightArrow, .home, .end: XCTAssertEqual(scrolling[index], turning[index])
                }
            }
        }
    }

    func testArrowsAndSpaceGoFromPanelToPanelAndTheOtherKeysByPage() {
        XCTAssertEqual(ReaderKey.allCases.filter(\.stepsPanels), [.leftArrow, .rightArrow, .space, .shiftSpace])
    }

    func testTurningByHandHidesTheBarsAndATapBringsThemBack() {
        for source in [ReaderTurnSource.swipe, .edgeTap, .fold, .scroll] {
            var chrome = ReaderChromeState()
            chrome.turned(by: source, isAtEnd: false)
            XCTAssertFalse(chrome.isShown)
            chrome.toggle()
            XCTAssertTrue(chrome.isShown)
        }
    }

    func testAPageTurnedByReadToMeLeavesTheBarsAsTheyAre() {
        var chrome = ReaderChromeState()
        chrome.turned(by: .narration, isAtEnd: false)
        XCTAssertTrue(chrome.isShown)
        chrome.toggle()
        chrome.turned(by: .narration, isAtEnd: false)
        XCTAssertFalse(chrome.isShown)
    }

    func testTheBarsStayForTheirOwnButtonsAndComeBackForKeysAndTheEnd() {
        var chrome = ReaderChromeState()
        chrome.turned(by: .controls, isAtEnd: false)
        XCTAssertTrue(chrome.isShown)
        chrome.toggle()
        chrome.turned(by: .keyboard, isAtEnd: false)
        XCTAssertTrue(chrome.isShown)
        chrome.turned(by: .swipe, isAtEnd: false)
        chrome.turned(by: .swipe, isAtEnd: true)
        XCTAssertTrue(chrome.isShown)
    }

    func testTheBarsAreThereForTheWayBack() {
        for source in [ReaderTurnSource.controls, .keyboard, .clock, .wayBack] {
            var chrome = ReaderChromeState()
            chrome.turned(by: source, isAtEnd: false)
            XCTAssertTrue(chrome.isShown, "\(source)")
        }
        // A tap on the clock while they are hidden brings them.
        var chrome = ReaderChromeState()
        chrome.toggle()
        chrome.turned(by: .clock, isAtEnd: false)
        XCTAssertTrue(chrome.isShown)
    }

    func testReadToMeHasThePageToItselfUntilItEnds() {
        var chrome = ReaderChromeState()
        chrome.reading(isOn: true, isPlaying: true)
        XCTAssertFalse(chrome.isShown)
        chrome.toggle()
        chrome.turned(by: .narration, isAtEnd: false)
        XCTAssertTrue(chrome.isShown, "a tap keeps them up while it goes on")
        chrome.toggle()
        chrome.reading(isOn: false, isPlaying: false)
        XCTAssertTrue(chrome.isShown)
        // Back after a launch, paused: the reader looks as it did.
        chrome.reading(isOn: true, isPlaying: false)
        XCTAssertTrue(chrome.isShown)
    }

    func testAPageIsSaidOnceToVoiceOver() {
        XCTAssertTrue(ReaderTurnSource.controls.saysPage(isAtEnd: false))
        XCTAssertFalse(ReaderTurnSource.narration.saysPage(isAtEnd: false))
        XCTAssertTrue(ReaderTurnSource.narration.saysPage(isAtEnd: true))
        XCTAssertFalse(ReaderTurnSource.rotor.saysPage(isAtEnd: true), "the rotor reads the page it lands on")
    }

    func testAPanelOnTheOtherPageOfASpreadTurnsNothing() {
        XCTAssertEqual(ReaderTurnSource.allCases.filter { !$0.turnsPage }, [.panel])
        XCTAssertFalse(ReaderTurnSource.panel.saysPage(isAtEnd: false))
        var chrome = ReaderChromeState()
        chrome.turned(by: .panel, isAtEnd: false)
        XCTAssertTrue(chrome.isShown, "the bars stay as they are")
    }

    func testATapOnThePageControlIsNoScrub() {
        XCTAssertFalse(PageScrubber.begins(x: 5, y: 2))
        XCTAssertFalse(PageScrubber.begins(x: 9, y: -30), "a swipe up from the bar")
        XCTAssertTrue(PageScrubber.begins(x: -8, y: 3))
    }

    func testTheTranscriptGoesWhereThereIsRoomForIt() {
        func place(narrow: Bool, low: Bool, large: Bool) -> TranscriptPlace {
            TranscriptPlace(isCompactWidth: narrow, isCompactHeight: low, isAccessibilitySize: large)
        }
        XCTAssertEqual(place(narrow: true, low: false, large: false), .sheet)
        XCTAssertEqual(place(narrow: true, low: true, large: false), .sheet)
        XCTAssertEqual(place(narrow: true, low: false, large: true), .below)
        XCTAssertEqual(place(narrow: true, low: true, large: true), .beside, "a phone on its side has no height to give")
        XCTAssertEqual(place(narrow: false, low: false, large: false), .beside)
        XCTAssertEqual(place(narrow: false, low: true, large: true), .beside)
    }

    func testTheTranscriptStepsAsideAtTheEndCardWhereverItStands() {
        for place in [TranscriptPlace.sheet, .beside, .below] {
            var standing = TranscriptStanding(isOpen: true, place: place, isAtEnd: false, givesWay: .no)
            XCTAssertTrue(standing.shows, "\(place)")
            standing.isAtEnd = true
            XCTAssertFalse(standing.shows, "\(place)")
            XCTAssertTrue(standing.isOpen, "nobody closed it")
            standing.isAtEnd = false
            XCTAssertTrue(standing.shows, "\(place)")
            // Another sheet lies over the words beside the page and under it, and only a sheet has to go for it.
            standing.givesWay = .asked
            XCTAssertEqual(standing.shows, place != .sheet, "\(place)")
        }
        XCTAssertFalse(TranscriptStanding(isOpen: false, place: .sheet, isAtEnd: false, givesWay: .no).shows)
    }

    /// What is kept is the person's own choice, so a comic that comes back after a launch comes back with its words.
    func testStepsAsideAreNoReasonToForgetTheTranscript() {
        var kept = KeptTranscript()
        kept.turned(on: true, with: "lantern", atLargeText: false)
        var standing = TranscriptStanding(isOpen: true, place: .sheet, isAtEnd: false, givesWay: .no)
        let changes: [(inout TranscriptStanding) -> Void] = [
            { $0.isAtEnd = true }, { $0.isAtEnd = false }, { $0.givesWay = .asked }, { $0.givesWay = .covered },
            { $0.givesWay = .no }
        ]
        for change in changes {
            let before = standing.isOpen
            change(&standing)
            // The reader keeps `isOpen`, and only when it changes.
            if standing.isOpen != before { kept.turned(on: standing.isOpen, with: "lantern", atLargeText: false) }
            var next = KeptTranscript(stored: kept.stored)
            XCTAssertTrue(next.opens("lantern", atLargeText: false))
        }
        XCTAssertTrue(standing.shows)
    }

    func testTheTranscriptWaitsForWhatItGaveWayTo() {
        var way = TranscriptGivesWay.no
        way.hears(isCovered: true)
        XCTAssertEqual(way, .no, "a layer that came by itself did not ask")
        way = .asked
        way.hears(isCovered: false)
        XCTAssertEqual(way, .asked, "the list of pages is still to come")
        let forWhatNeverComes = way.patience
        way.hears(isCovered: true)
        XCTAssertEqual(way, .covered)
        way.hears(isCovered: false)
        XCTAssertEqual(way, .covered, "it is leaving the screen, and a sheet that comes too soon does not show")
        XCTAssertGreaterThanOrEqual(way.patience, QuestionRoom.leaving)
        XCTAssertGreaterThan(forWhatNeverComes, way.patience, "a question waits for a sheet to leave too")
        XCTAssertEqual(TranscriptGivesWay.no.patience, 0)
    }

    func testTheBarsSayThePagesOwnNumber() {
        XCTAssertNil(PageCount.text(number: 0, lastNumber: 20, isAtEnd: false), "Cover")
        XCTAssertEqual(PageCount.text(number: 3, lastNumber: 20, isAtEnd: false), "of 20", "the fourth of 21 leaves")
        XCTAssertNil(PageCount.text(number: 20, lastNumber: 20, isAtEnd: true), "The End")
        XCTAssertEqual(PageCount.text(number: 5, lastNumber: 0, isAtEnd: false), "of 5", "never past the last")
    }

    func testTheScrubberRunsInTheReadingDirection() {
        XCTAssertEqual(PageScrubber.position(x: 0, width: 300, count: 4, rightToLeft: false), 0)
        XCTAssertEqual(PageScrubber.position(x: 190, width: 300, count: 4, rightToLeft: false), 2)
        XCTAssertEqual(PageScrubber.position(x: 900, width: 300, count: 4, rightToLeft: false), 3)
        XCTAssertEqual(PageScrubber.position(x: 0, width: 300, count: 4, rightToLeft: true), 3)
        XCTAssertEqual(PageScrubber.position(x: 5, width: 300, count: 1, rightToLeft: false), 0)
        for rightToLeft in [false, true] {
            for position in 0..<7 {
                let share = PageScrubber.share(of: position, count: 7, rightToLeft: rightToLeft)
                XCTAssertEqual(PageScrubber.position(x: share * 300, width: 300, count: 7, rightToLeft: rightToLeft),
                               position)
            }
        }
    }
}
