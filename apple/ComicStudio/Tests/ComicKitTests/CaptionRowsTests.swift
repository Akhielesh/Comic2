import XCTest
@testable import ComicKit

/// Which rows of a long line Read to me's bar shows while it is said.
final class CaptionRowsTests: XCTestCase {
    private func top(_ share: Double, of rows: Int, showing visible: Int = 2) -> Int {
        CaptionRows.top(share: share, rows: rows, visible: visible)
    }

    func testALineThatFitsNeverMoves() {
        for share in [0, 0.5, 1, 1.5] {
            XCTAssertEqual(top(share, of: 1), 0)
            XCTAssertEqual(top(share, of: 2), 0)
        }
        XCTAssertNil(CaptionRows(height: 20, one: 20, two: 20, place: 40), "one row")
        XCTAssertNil(CaptionRows(height: 40, one: 20, two: 40, place: 40), "two rows in their place")
        XCTAssertNil(CaptionRows(height: 41, one: 20, two: 40, place: 40), "measured a little too tall")
        XCTAssertNil(CaptionRows(height: 0, one: 0, two: 0, place: 40), "not laid out yet")
    }

    func testTheRowBeingReadStandsOnTopAndTheLastRowsStay() {
        XCTAssertEqual([0, 0.5, 1, 1.5].map { top($0, of: 3) }, [0, 1, 1, 1])
        XCTAssertEqual([0, 0.5, 1, 1.5].map { top($0, of: 9) }, [0, 4, 7, 7])
        XCTAssertEqual([0, 0.5, 1, 1.5].map { top($0, of: 2, showing: 1) }, [0, 0, 1, 1])
        XCTAssertEqual([0, 0.5, 1, 1.5].map { top($0, of: 9, showing: 1) }, [0, 4, 8, 8])
    }

    func testTheWordsGoOneRowAtATimeAndNeverBack() {
        let rows = stride(from: 0, through: 1, by: 0.01).map { top($0, of: 9) }
        XCTAssertTrue(zip(rows, rows.dropFirst()).allSatisfy { $1 == $0 || $1 == $0 + 1 })
        XCTAssertEqual(rows.last, 7)
    }

    func testARowIsNotGoneBeforeItIsRead() {
        // Three and a half rows of words: the first is said after 2/7 of them, and goes no sooner.
        XCTAssertEqual(top(0.28, of: 4), 0)
        XCTAssertEqual(top(0.29, of: 4), 1)
    }

    func testAnUnknownShareStaysAtTheTop() throws {
        XCTAssertEqual(top(.nan, of: 9), 0)
        XCTAssertEqual(top(-1, of: 9), 0)
        let rows = try XCTUnwrap(CaptionRows(height: 180, one: 20, two: 40, place: 40))
        XCTAssertEqual(rows.top(share: nil), 0)
        XCTAssertEqual(rows.top(share: .infinity), 0)
    }

    func testRowsAreCountedFromTheirHeights() throws {
        let plain = try XCTUnwrap(CaptionRows(height: 180, one: 20, two: 40, place: 40))
        XCTAssertEqual([plain.count, plain.visible], [9, 2])
        // Space between the rows: 19 for a row, 21 from one to the next.
        let spaced = try XCTUnwrap(CaptionRows(height: 187, one: 19, two: 40, place: 40))
        XCTAssertEqual([spaced.count, spaced.visible], [9, 2])
        // A script that stands taller than the letters the place was measured with: one row shows whole.
        let tall = try XCTUnwrap(CaptionRows(height: 78, one: 26, two: 52, place: 40))
        XCTAssertEqual([tall.count, tall.visible], [3, 1])
        let single = try XCTUnwrap(CaptionRows(height: 100, one: 50, two: 100, place: 50))
        XCTAssertEqual([single.count, single.visible], [2, 1])
    }

    /// A scroll view that lines up the point `anchor` of the words with the same point of their place has moved them by
    /// `anchor` times what does not fit.
    func testTheAnchorPutsARowsOwnTopAtTheTop() throws {
        let rows = try XCTUnwrap(CaptionRows(height: 180, one: 20, two: 40, place: 40))
        for top in 0...7 {
            XCTAssertEqual(rows.anchor(top: top) * (180 - 40), Double(top) * 20, accuracy: 0.001)
        }
        XCTAssertEqual(rows.anchor(top: 7), 1)
        let tall = try XCTUnwrap(CaptionRows(height: 78, one: 26, two: 52, place: 40))
        XCTAssertEqual(tall.anchor(top: 1) * (78 - 40), 26, accuracy: 0.001)
        XCTAssertEqual(tall.anchor(top: 2), 1, "the last row ends at the bottom")
    }
}
