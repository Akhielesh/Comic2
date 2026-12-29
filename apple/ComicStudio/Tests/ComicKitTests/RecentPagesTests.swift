import XCTest
@testable import ComicKit

/// The small copies a long comic keeps in memory.
final class RecentPagesTests: XCTestCase {
    private func used(_ pages: some Sequence<Int>) -> RecentPages<Int> {
        var recent = RecentPages<Int>()
        for page in pages { recent.use(page) }
        return recent
    }

    func testAShortComicKeepsEveryPage() {
        var recent = used(0..<RecentPages<Int>.limit)
        XCTAssertEqual(recent.letGo(needed: []), [])
    }

    func testTheOnesUsedLongestAgoGoFirst() {
        var recent = used([1, 2, 3, 4])
        recent.use(1)
        XCTAssertEqual(recent.letGo(downTo: 2, needed: []), [2, 3])
        XCTAssertEqual(recent.letGo(downTo: 2, needed: []), [], "they are gone")
        XCTAssertEqual(recent.letGo(downTo: 0, needed: []), [4, 1])
    }

    func testThePagesBeingReadStayHoweverLongAgoTheyWereUsed() {
        var recent = used(1...6)
        XCTAssertEqual(recent.letGo(downTo: 3, needed: [1, 2]), [3, 4, 5])
        XCTAssertEqual(recent.letGo(downTo: 0, needed: [1, 2]), [6])
        XCTAssertEqual(recent.letGo(downTo: 0, needed: [1, 2]), [])
    }

    func testLookingThroughALongComicStaysWithinTheLimit() {
        var recent = RecentPages<Int>()
        var held: Set<Int> = []
        for page in 0..<400 {
            recent.use(page)
            held.insert(page)
            held.subtract(recent.letGo(needed: [0]))
            XCTAssertLessThanOrEqual(held.count, RecentPages<Int>.limit)
        }
        XCTAssertTrue(held.contains(0) && held.contains(399))
    }
}
