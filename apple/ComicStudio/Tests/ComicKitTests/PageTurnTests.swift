import Foundation
import XCTest
@testable import ComicKit

/// § 5.2 and § 5.3: which style a turn uses, its geometry, and when a released page turns.
final class PageTurnTests: XCTestCase {
    func testTheReadersPickWinsThenTheCreatorsThenFlip() {
        XCTAssertEqual(PageTurnStyle.resolved(readerPick: .fade, creator: .slide), .fade)
        XCTAssertEqual(PageTurnStyle.resolved(readerPick: nil, creator: .slide), .slide)
        XCTAssertEqual(PageTurnStyle.resolved(readerPick: nil, creator: nil), .flip)
        XCTAssertEqual(PageTurnStyle.allCases.map(\.title), ["Flip", "Paper", "Slide", "Fade"])
    }

    func testAStoredPaperNobodyChoseIsFlip() {
        XCTAssertEqual(PageTurnStyle.creatorChoice(turn: "paper", chosen: false), .flip)
        XCTAssertEqual(PageTurnStyle.creatorChoice(turn: "paper", chosen: true), .paper)
        XCTAssertEqual(PageTurnStyle.creatorChoice(turn: "slide", chosen: false), .slide)
        XCTAssertEqual(PageTurnStyle.creatorChoice(turn: "curl", chosen: true), .flip)
        XCTAssertEqual(PageTurnStyle.creatorChoice(turn: nil, chosen: false), .flip)
    }

    func testReduceMotionIsInstantInEveryStyle() {
        for style in PageTurnStyle.allCases {
            for lowPower in [false, true] {
                let rendering = PageTurnRendering(style: style, reduceMotion: true, lowPower: lowPower)
                XCTAssertEqual(rendering, .instant)
                XCTAssertEqual(rendering.duration, 0)
            }
        }
    }

    func testLowPowerModeTurnsPaperAndFadeIntoSlide() {
        func rendering(_ style: PageTurnStyle, _ lowPower: Bool) -> PageTurnRendering {
            PageTurnRendering(style: style, reduceMotion: false, lowPower: lowPower)
        }
        XCTAssertEqual(PageTurnStyle.allCases.map { rendering($0, false) }, [.flip, .paper, .slide, .fade])
        XCTAssertEqual(PageTurnStyle.allCases.map { rendering($0, true) }, [.flip, .slide, .slide, .slide])
    }

    func testEveryTurnStartsOnTheOldPageAndEndsFlatOnTheNew() {
        for rendering in [PageTurnRendering.flip, .slide, .fade, .paper, .instant] {
            for forward in [true, false] {
                for rightToLeft in [true, false] {
                    let start = PageTurnMotion.frame(rendering, progress: 0, forward: forward,
                                                     rightToLeft: rightToLeft, width: 400)
                    let end = PageTurnMotion.frame(rendering, progress: 1, forward: forward,
                                                   rightToLeft: rightToLeft, width: 400)
                    assertFlat(start.leaving, "\(rendering) starts with the old page at rest")
                    assertFlat(end.arriving, "\(rendering) ends with the new page at rest")
                }
            }
        }
    }

    func testASlideFollowsTheFinger() {
        let turn = PageTurnMotion.frame(.slide, progress: 0.25, forward: true, rightToLeft: false, width: 400)
        XCTAssertEqual(turn.leaving.offset, -100)
        XCTAssertEqual(turn.arriving.offset, 300)
        let mirrored = PageTurnMotion.frame(.slide, progress: 0.25, forward: true, rightToLeft: true, width: 400)
        XCTAssertEqual(mirrored.leaving.offset, 100)
        XCTAssertEqual(mirrored.arriving.offset, -300)
    }

    func testAFlipSwingsFromTheSpineAndGoingBackIsTheSameTurnReversed() {
        let forward = PageTurnMotion.frame(.flip, progress: 0.3, forward: true, rightToLeft: false, width: 400)
        XCTAssertEqual(forward.leaving.hinge, 0)
        XCTAssertEqual(forward.leaving.angle, -8.4, accuracy: 0.001)
        XCTAssertFalse(forward.arrivingIsOnTop)
        let back = PageTurnMotion.frame(.flip, progress: 0.7, forward: false, rightToLeft: false, width: 400)
        XCTAssertEqual(back.arriving.offset, forward.leaving.offset, accuracy: 0.001)
        XCTAssertEqual(back.arriving.angle, forward.leaving.angle, accuracy: 0.001)
        XCTAssertEqual(back.leaving.scale, forward.arriving.scale, accuracy: 0.001)
        XCTAssertTrue(back.arrivingIsOnTop)
        let mirrored = PageTurnMotion.frame(.flip, progress: 1, forward: true, rightToLeft: true, width: 400)
        XCTAssertEqual(mirrored.leaving, PageTurnPose(offset: 400, angle: 28, hinge: 1))
    }

    func testADragsDirectionAndDistance() {
        XCTAssertTrue(PageTurnMotion.isForward(translation: -10, rightToLeft: false))
        XCTAssertTrue(PageTurnMotion.isForward(translation: 10, rightToLeft: true))
        XCTAssertFalse(PageTurnMotion.isForward(translation: 10, rightToLeft: false))
        XCTAssertEqual(PageTurnMotion.progress(translation: -100, forward: true, rightToLeft: false, width: 400), 0.25)
        XCTAssertEqual(PageTurnMotion.progress(translation: 100, forward: false, rightToLeft: false, width: 400), 0.25)
        XCTAssertEqual(PageTurnMotion.progress(translation: 100, forward: true, rightToLeft: false, width: 400), 0)
        XCTAssertEqual(PageTurnMotion.progress(translation: -900, forward: true, rightToLeft: false, width: 400), 1)
        XCTAssertEqual(PageTurnMotion.progress(translation: -9, forward: true, rightToLeft: false, width: 0), 0)
    }

    func testAReleasedPageTurnsPastAThirdOrOnAFlick() {
        func commits(_ progress: Double, _ velocity: Double) -> Bool {
            PageTurnMotion.commits(progress: progress, velocity: velocity, forward: true, rightToLeft: false)
        }
        XCTAssertFalse(commits(0.3, 0))
        XCTAssertTrue(commits(0.34, 0))
        XCTAssertTrue(commits(0.08, -700), "a quick flick forward")
        XCTAssertFalse(commits(0.6, 700), "flung back")
        XCTAssertFalse(commits(0, -700), "nothing has moved")
        XCTAssertTrue(PageTurnMotion.commits(progress: 0.08, velocity: 700, forward: true, rightToLeft: true))
    }

    func testAPageWithNowhereToGoGivesALittle() {
        let small = PageTurnMotion.resisted(translation: 40, width: 400)
        let large = PageTurnMotion.resisted(translation: 4_000, width: 400)
        XCTAssertGreaterThan(small, 0)
        XCTAssertLessThan(small, 40)
        XCTAssertLessThan(large, 72)
        XCTAssertEqual(PageTurnMotion.resisted(translation: -40, width: 400), -small, accuracy: 0.001)
        XCTAssertEqual(PageTurnMotion.resisted(translation: 0, width: 400), 0)
    }

    private func assertFlat(_ pose: PageTurnPose, _ message: String, file: StaticString = #filePath,
                            line: UInt = #line) {
        XCTAssertEqual(pose.offset, 0, accuracy: 0.001, message, file: file, line: line)
        XCTAssertEqual(pose.angle, 0, accuracy: 0.001, message, file: file, line: line)
        XCTAssertEqual(pose.scale, 1, accuracy: 0.001, message, file: file, line: line)
        XCTAssertEqual(pose.opacity, 1, accuracy: 0.001, message, file: file, line: line)
        XCTAssertEqual(pose.shade, 0, accuracy: 0.001, message, file: file, line: line)
    }
}
