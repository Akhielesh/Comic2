import Foundation
import XCTest
@testable import ComicKit

/// R56: the web's spread rules. Positions are indices in the page list; position 0 is the cover.
final class SpreadPaginationTests: XCTestCase {
    private func spread(_ current: Int, of count: Int) -> ComicSpreadPagination {
        ComicSpreadPagination(current: current, count: count, usesSpreads: true)
    }

    func testTheCoverStandsAlone() {
        let cover = spread(0, of: 5)
        XCTAssertEqual(cover.visible, 0..<1)
        XCTAssertNil(cover.previous)
        XCTAssertEqual(cover.next, 1)
    }

    func testInsidePagesPairAfterTheCover() {
        XCTAssertEqual(spread(1, of: 5).visible, 1..<3)
        XCTAssertEqual(spread(2, of: 5).visible, 1..<3)
        XCTAssertEqual(spread(3, of: 5).visible, 3..<5)
        XCTAssertEqual(spread(4, of: 5).visible, 3..<5)
        XCTAssertEqual(spread(1, of: 5).next, 3)
        XCTAssertEqual(spread(2, of: 5).previous, 0, "the spread before the first pair is the cover alone")
        XCTAssertEqual(spread(4, of: 5).previous, 1)
        XCTAssertNil(spread(4, of: 5).next)
    }

    /// A book with a page design pairs as its page numbers do: with the cover its first page may stand alone too, and
    /// without a cover its pages pair from the first.
    func testABookSaysHowManyPagesStandAlone() {
        func spreads(alone: Int, of count: Int) -> [Range<Int>] {
            var (forward, back): ([Range<Int>], [Range<Int>]) = ([], [])
            var position: Int? = 0
            while let current = position {
                let page = ComicSpreadPagination(current: current, count: count, usesSpreads: true, alone: alone)
                forward.append(page.visible)
                position = page.next
            }
            position = count - 1
            while let current = position {
                let page = ComicSpreadPagination(current: current, count: count, usesSpreads: true, alone: alone)
                back.append(page.visible)
                position = page.previous
            }
            XCTAssertEqual(back.reversed(), forward, "alone: \(alone)")
            return forward
        }
        XCTAssertEqual(spreads(alone: 0, of: 5), [0..<2, 2..<4, 4..<5])
        XCTAssertEqual(spreads(alone: 1, of: 5), [0..<1, 1..<3, 3..<5])
        XCTAssertEqual(spreads(alone: 2, of: 5), [0..<1, 1..<2, 2..<4, 4..<5])
        XCTAssertEqual(spreads(alone: 2, of: 1), [0..<1])
    }

    func testAnUnpairedLastPageStandsAlone() {
        let last = spread(3, of: 4)
        XCTAssertEqual(last.visible, 3..<4)
        XCTAssertNil(last.next)
        XCTAssertEqual(last.previous, 1)
        XCTAssertEqual(spread(1, of: 2).visible, 1..<2, "a cover and one page: the page stands alone")
    }

    func testTheChosenPageStaysWhenTheSpreadCloses() {
        let open = spread(2, of: 5)
        XCTAssertEqual(open.visible, 1..<3)
        let closed = ComicSpreadPagination(current: open.current, count: open.count, usesSpreads: false)
        XCTAssertEqual(closed.visible, 2..<3)
        XCTAssertEqual(closed.previous, 1)
        XCTAssertEqual(closed.next, 3)
    }

    func testSinglePagesStepOneAtATime() {
        let page = ComicSpreadPagination(current: 2, count: 4, usesSpreads: false)
        XCTAssertEqual(page.visible, 2..<3)
        XCTAssertEqual(page.previous, 1)
        XCTAssertEqual(page.next, 3)
        XCTAssertNil(ComicSpreadPagination(current: 0, count: 4, usesSpreads: false).previous)
        XCTAssertNil(ComicSpreadPagination(current: 3, count: 4, usesSpreads: false).next)
    }

    func testTurningThroughABookVisitsEverySpreadOnceEachWay() {
        var forward: [Range<Int>] = []
        var position: Int? = 0
        while let current = position {
            let pagination = spread(current, of: 6)
            forward.append(pagination.visible)
            position = pagination.next
        }
        XCTAssertEqual(forward, [0..<1, 1..<3, 3..<5, 5..<6])

        var backward: [Range<Int>] = []
        position = 5
        while let current = position {
            let pagination = spread(current, of: 6)
            backward.append(pagination.visible)
            position = pagination.previous
        }
        XCTAssertEqual(backward, Array(forward.reversed()))
    }

    func testAPositionOutsideTheBookShowsNothing() {
        for pagination in [spread(-1, of: 3), spread(3, of: 3), spread(0, of: 0),
                           ComicSpreadPagination(current: 5, count: 2, usesSpreads: false)] {
            XCTAssertTrue(pagination.visible.isEmpty, "\(pagination)")
            XCTAssertNil(pagination.previous, "\(pagination)")
            XCTAssertNil(pagination.next, "\(pagination)")
        }
    }
}
