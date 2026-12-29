import Foundation
import XCTest
@testable import ComicKit

/// Read to me asked for before its comic is open.
final class ReadAloudAskTests: XCTestCase {
    private let comic = "Ab3dEf6hIj9kLm2nP"
    private let now = Date(timeIntervalSince1970: 1_790_000_000)

    func testItIsOnlyForItsOwnComic() {
        let ask = ReadAloudAsk(comic: comic, now: now)
        XCTAssertTrue(ask.isFor(comic, now: now))
        XCTAssertFalse(ask.isFor("DSOriginalBird001", now: now))
    }

    func testItLapses() {
        let ask = ReadAloudAsk(comic: comic, now: now)
        XCTAssertTrue(ask.isFor(comic, now: now.addingTimeInterval(ReadAloudAsk.lasts - 1)))
        XCTAssertFalse(ask.isFor(comic, now: now.addingTimeInterval(ReadAloudAsk.lasts)))
        XCTAssertFalse(ask.isFor(comic, now: now.addingTimeInterval(-60)), "the clock was set back")
    }
}
