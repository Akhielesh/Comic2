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

    func testTurningByHandHidesTheBarsAndATapBringsThemBack() {
        for source in [ReaderTurnSource.swipe, .edgeTap, .fold] {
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

    func testTheTranscriptGoesWhereThereIsRoomForIt() {
        XCTAssertEqual(TranscriptPlace(isCompactWidth: true, isAccessibilitySize: false), .sheet)
        XCTAssertEqual(TranscriptPlace(isCompactWidth: true, isAccessibilitySize: true), .below)
        XCTAssertEqual(TranscriptPlace(isCompactWidth: false, isAccessibilitySize: false), .beside)
        XCTAssertEqual(TranscriptPlace(isCompactWidth: false, isAccessibilitySize: true), .beside)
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
