import Foundation
#if canImport(CoreGraphics)
import CoreGraphics // CGRect is Equatable only with CoreGraphics on Apple platforms
#endif
import XCTest
@testable import ComicKit

/// R56: where pages sit, with and without a fold. Coordinates start at the leading edge.
final class ReadingAreaTests: XCTestCase {
    func testTwoPagesMeetAtATwelvePointGutter() {
        let area = ComicReadingArea(size: CGSize(width: 1000, height: 800), division: nil,
                                    minimumPageWidth: 244, allowsSpreads: true)
        XCTAssertEqual(area.leading, CGRect(x: 0, y: 0, width: 494, height: 800))
        XCTAssertEqual(area.trailing, CGRect(x: 506, y: 0, width: 494, height: 800))
        XCTAssertEqual(area.single, CGRect(x: 0, y: 0, width: 1000, height: 800), "one page uses the whole area")
        XCTAssertTrue(area.hasSpread)
    }

    func testANarrowAreaOrAnAccessibilityLayoutShowsOnePage() {
        let narrow = ComicReadingArea(size: CGSize(width: 480, height: 800), division: nil,
                                      minimumPageWidth: 244, allowsSpreads: true)
        XCTAssertFalse(narrow.hasSpread, "234-point halves are narrower than a page")
        XCTAssertEqual(narrow.single, CGRect(x: 0, y: 0, width: 480, height: 800))
        let exact = ComicReadingArea(size: CGSize(width: 500, height: 800), division: nil,
                                     minimumPageWidth: 244, allowsSpreads: true)
        XCTAssertTrue(exact.hasSpread, "244-point halves are wide enough")
        let notAllowed = ComicReadingArea(size: CGSize(width: 1000, height: 800), division: nil,
                                          minimumPageWidth: 244, allowsSpreads: false)
        XCTAssertFalse(notAllowed.hasSpread)
    }

    func testAVerticalFoldIsTheGutterAndOnePageAvoidsIt() {
        let centred = ComicReadingArea(size: CGSize(width: 1200, height: 800),
                                       division: CGRect(x: 590, y: 0, width: 20, height: 800),
                                       minimumPageWidth: 244, allowsSpreads: true)
        XCTAssertEqual(centred.leading, CGRect(x: 0, y: 0, width: 590, height: 800))
        XCTAssertEqual(centred.trailing, CGRect(x: 610, y: 0, width: 590, height: 800))
        XCTAssertEqual(centred.single, centred.leading, "one page sits on one side of the fold, not across it")
        XCTAssertTrue(centred.hasSpread)

        let offCentre = ComicReadingArea(size: CGSize(width: 1200, height: 800),
                                         division: CGRect(x: 500, y: 0, width: 20, height: 800),
                                         minimumPageWidth: 244, allowsSpreads: true)
        XCTAssertEqual(offCentre.single, CGRect(x: 520, y: 0, width: 680, height: 800), "the wider side")
        XCTAssertTrue(offCentre.hasSpread)

        let cramped = ComicReadingArea(size: CGSize(width: 1200, height: 800),
                                       division: CGRect(x: 200, y: 0, width: 20, height: 800),
                                       minimumPageWidth: 244, allowsSpreads: true)
        XCTAssertFalse(cramped.hasSpread, "a 200-point side cannot hold a page")
        XCTAssertEqual(cramped.single, CGRect(x: 220, y: 0, width: 980, height: 800))
    }

    func testAHorizontalFoldKeepsOnePageInTheTallerPart() {
        let tabletop = ComicReadingArea(size: CGSize(width: 800, height: 1200),
                                        division: CGRect(x: 0, y: 700, width: 800, height: 20),
                                        minimumPageWidth: 244, allowsSpreads: true)
        XCTAssertEqual(tabletop.single, CGRect(x: 0, y: 0, width: 800, height: 700))
        XCTAssertEqual(tabletop.leading, tabletop.single)
        XCTAssertEqual(tabletop.trailing, .zero)
        XCTAssertFalse(tabletop.hasSpread, "never a spread across a horizontal fold")

        let lowerHalf = ComicReadingArea(size: CGSize(width: 800, height: 1200),
                                         division: CGRect(x: 0, y: 300, width: 800, height: 20),
                                         minimumPageWidth: 244, allowsSpreads: true)
        XCTAssertEqual(lowerHalf.single, CGRect(x: 0, y: 320, width: 800, height: 880))
        XCTAssertFalse(lowerHalf.hasSpread)
    }

    func testAFoldIsClippedToTheArea() {
        let area = ComicReadingArea(size: CGSize(width: 1200, height: 800),
                                    division: CGRect(x: 590, y: -40, width: 20, height: 900),
                                    minimumPageWidth: 244, allowsSpreads: true)
        XCTAssertEqual(area.leading, CGRect(x: 0, y: 0, width: 590, height: 800))
        XCTAssertEqual(area.trailing, CGRect(x: 610, y: 0, width: 590, height: 800))
    }

    func testSpreadPagesFollowTheReadingDirection() {
        let area = ComicReadingArea(size: CGSize(width: 1000, height: 800), division: nil,
                                    minimumPageWidth: 244, allowsSpreads: true)
        XCTAssertEqual(area.region(for: 1, in: 1..<3, rightToLeft: false), area.leading)
        XCTAssertEqual(area.region(for: 2, in: 1..<3, rightToLeft: false), area.trailing)
        XCTAssertEqual(area.region(for: 1, in: 1..<3, rightToLeft: true), area.trailing,
                       "right to left: the earlier page is on the trailing side")
        XCTAssertEqual(area.region(for: 2, in: 1..<3, rightToLeft: true), area.leading)
        for rightToLeft in [false, true] {
            XCTAssertEqual(area.region(for: 0, in: 0..<1, rightToLeft: rightToLeft), area.single, "the cover alone")
            XCTAssertEqual(area.region(for: 3, in: 3..<4, rightToLeft: rightToLeft), area.single,
                           "an unpaired last page")
        }
    }
}
