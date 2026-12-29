import XCTest
@testable import ComicKit

/// The files the Studio hands over: one at a time, in the order they were asked for.
final class StudioFileQueueTests: XCTestCase {
    private let first = UUID()
    private let second = UUID()

    func testAFileIsShownOnceItIsSaved() {
        var queue = StudioFileQueue()
        XCTAssertFalse(queue.isPreparing)
        XCTAssertNil(queue.next)
        XCTAssertTrue(queue.add(first))
        XCTAssertTrue(queue.isPreparing)
        XCTAssertNil(queue.next)
        queue.finish(first, .saved)
        XCTAssertFalse(queue.isPreparing, "Nobody waits for a file that is there.")
        XCTAssertEqual(queue.next?.id, first)
        XCTAssertEqual(queue.next?.outcome, .saved)
        queue.remove(first)
        XCTAssertEqual(queue, StudioFileQueue())
    }

    func testTheSecondFileWaitsForTheFirstHoweverFastItWas() {
        var queue = StudioFileQueue()
        XCTAssertTrue(queue.add(first))
        XCTAssertTrue(queue.add(second))
        queue.finish(second, .saved)
        XCTAssertNil(queue.next)
        XCTAssertTrue(queue.isPreparing)
        queue.finish(first, .failed)
        XCTAssertEqual(queue.next?.id, first)
        XCTAssertEqual(queue.next?.outcome, .failed)
        queue.remove(first)
        XCTAssertEqual(queue.next?.id, second)
        XCTAssertFalse(queue.isPreparing)
    }

    func testTheNextFileCanStillBeOnItsWay() {
        var queue = StudioFileQueue()
        XCTAssertTrue(queue.add(first))
        queue.finish(first, .saved)
        XCTAssertTrue(queue.add(second))
        XCTAssertFalse(queue.isPreparing, "The first one's sheet is up.")
        queue.remove(first)
        XCTAssertTrue(queue.isPreparing)
        queue.finish(second, .failed)
        XCTAssertFalse(queue.isPreparing, "It will not come.")
    }

    func testMoreThanFiveWaitingAreDropped() {
        var queue = StudioFileQueue()
        let ids = (0..<8).map { _ in UUID() }
        XCTAssertEqual(ids.map { queue.add($0) }, [true, true, true, true, true, true, false, false])
        queue.finish(ids[7], .saved)
        queue.finish(ids[0], .saved)
        queue.remove(ids[0])
        XCTAssertTrue(queue.add(ids[7]), "There is room again.")
        for id in ids[1...5] {
            queue.finish(id, .saved)
            XCTAssertEqual(queue.next?.id, id)
            queue.remove(id)
        }
        XCTAssertNil(queue.next, "What was said about a dropped file is not kept.")
        XCTAssertTrue(queue.isPreparing)
    }

    func testAMinuteWithNothingOfAFileIsEnough() {
        XCTAssertEqual(StudioFilePatience.lookEvery * StudioFilePatience.mostQuietLooks, 60)
        var patience = StudioFilePatience()
        for _ in 1..<StudioFilePatience.mostQuietLooks { XCTAssertFalse(patience.isOver(bytes: 0)) }
        XCTAssertTrue(patience.isOver(bytes: 0))
    }

    func testAFileThatComesSlowlyIsWaitedForUntilItStops() {
        var patience = StudioFilePatience()
        for look in 1...100 { XCTAssertFalse(patience.isOver(bytes: Int64(look))) }
        for _ in 1..<StudioFilePatience.mostQuietLooks { XCTAssertFalse(patience.isOver(bytes: 100)) }
        XCTAssertFalse(patience.isOver(bytes: 101), "It goes on.")
        for _ in 1..<StudioFilePatience.mostQuietLooks { XCTAssertFalse(patience.isOver(bytes: 101)) }
        XCTAssertTrue(patience.isOver(bytes: 101))
    }
}
