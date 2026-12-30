import Foundation
import XCTest
@testable import ComicKit

/// What the reader finds again after the system has ended the app (§ 2.8): Read to me's line and the open transcript.
final class ReaderComesBackTests: XCTestCase {
    private let suite = "ReaderComesBackTests"
    private let noon = Date(timeIntervalSince1970: 1_000_000)
    private let lantern = LibrarySamples.slug(1), harbour = LibrarySamples.slug(2)
    private var defaults: UserDefaults!

    override func setUp() {
        super.setUp()
        defaults = UserDefaults(suiteName: suite)
        defaults.removePersistentDomain(forName: suite)
    }

    override func tearDown() {
        defaults.removePersistentDomain(forName: suite)
        super.tearDown()
    }

    private func leave(at line: String = "p3:l2") {
        ReadingKeeper(defaults: defaults).keep(line: line, edition: "en", of: lantern, now: noon)
    }

    func testTheLineComesBackOnceInTheNextRun() {
        leave()
        let keeper = ReadingKeeper(defaults: defaults)
        XCTAssertEqual(keeper.line(for: lantern, edition: "en", now: noon.addingTimeInterval(3_600)), "p3:l2")
        XCTAssertNil(keeper.line(for: lantern, edition: "en", now: noon), "opened again, the comic is quiet")
    }

    func testTheLineLapsesAfterADay() {
        leave()
        let late = noon.addingTimeInterval(24 * 3_600)
        XCTAssertNil(ReadingKeeper(defaults: defaults).line(for: lantern, edition: "en", now: late))
        XCTAssertNil(ReadingKeeper(defaults: defaults).line(for: lantern, edition: "en", now: noon), "and is gone")
        leave()
        XCTAssertNil(ReadingKeeper(defaults: defaults).line(for: lantern, edition: "en", now: noon.addingTimeInterval(-60)),
                     "a clock that was set back")
    }

    func testAnotherComicOrEditionLetsTheLineGo() {
        for (comic, edition) in [(harbour, "en"), (lantern, "hi")] {
            leave()
            let keeper = ReadingKeeper(defaults: defaults)
            XCTAssertNil(keeper.line(for: comic, edition: edition, now: noon))
            XCTAssertNil(ReadingKeeper(defaults: defaults).line(for: lantern, edition: "en", now: noon))
        }
    }

    func testAReadingOfThisRunNeverComesBackByItself() {
        let keeper = ReadingKeeper(defaults: defaults)
        keeper.keep(line: "p1:l1", edition: "en", of: lantern, now: noon)
        XCTAssertNil(keeper.line(for: lantern, edition: "en", now: noon), "another window has it")
        keeper.forget()
        XCTAssertNil(ReadingKeeper(defaults: defaults).line(for: lantern, edition: "en", now: noon), "it was closed")
        leave()
        XCTAssertNil(ReadingKeeper(defaults: defaults, bringsBack: false).line(for: lantern, edition: "en", now: noon))
    }

    func testTheOpenTranscriptComesBackWithItsComic() {
        var kept = KeptTranscript()
        XCTAssertFalse(kept.opens(lantern, atLargeText: false))
        kept.turned(on: true, with: lantern, atLargeText: false)
        var next = KeptTranscript(stored: kept.stored)
        XCTAssertTrue(next.opens(lantern, atLargeText: false))
        XCTAssertFalse(next.opens(harbour, atLargeText: false), "another comic opens as ever")

        kept.readerClosed()
        next = KeptTranscript(stored: kept.stored)
        XCTAssertFalse(next.opens(lantern, atLargeText: false), "the person closed the comic")

        // A full screen over the reader, such as a report, reads as closed until the reader is back.
        kept.turned(on: true, with: lantern, atLargeText: false)
        next = KeptTranscript(stored: kept.stored)
        XCTAssertTrue(next.opens(lantern, atLargeText: false))
    }

    func testAtTheLargestSizesTheTranscriptOpensUntilItIsClosed() {
        var kept = KeptTranscript(stored: "not kept")
        XCTAssertTrue(kept.opens(lantern, atLargeText: true))
        kept.turned(on: false, with: lantern, atLargeText: true)
        kept.readerClosed()
        XCTAssertFalse(kept.opens(harbour, atLargeText: true))
        kept.turned(on: true, with: harbour, atLargeText: true)
        XCTAssertTrue(kept.opens(lantern, atLargeText: true))
    }

    func testAComicThatLeavesNothingBehindIsNotKept() {
        var kept = KeptTranscript()
        XCTAssertFalse(kept.opens(nil, atLargeText: false))
        kept.turned(on: true, with: nil, atLargeText: false)
        XCTAssertFalse(kept.opens(nil, atLargeText: false))
    }
}
