import Foundation
import XCTest
@testable import ComicKit

/// Clear reading history: every kept place goes, and nothing else.
final class ReadingHistoryTests: XCTestCase {
    private let suite = "ReadingHistoryTests"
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

    func testClearingForgetsEveryPlaceAndKeepsTheRest() {
        let history = ReadingHistory(defaults: defaults)
        XCTAssertTrue(history.isEmpty)

        let places = ReadingPlaceStore(defaults: defaults)
        places.save(page: 4, edition: "en", for: LibrarySamples.slug(1))
        places.save(page: 9, edition: "hi", for: LibrarySamples.slug(2))
        // An earlier build kept only the page.
        defaults.set(3, forKey: ReadingPlaceStore.pageKey(LibrarySamples.slug(3)))
        defaults.set("night", forKey: "ComicStudio.reader.room")
        XCTAssertFalse(history.isEmpty)

        history.clear()
        XCTAssertTrue(history.isEmpty)
        for number in 1...3 {
            XCTAssertNil(places.record(for: LibrarySamples.slug(number)))
            XCTAssertNil(places.earlierPage(for: LibrarySamples.slug(number)))
        }
        XCTAssertEqual(defaults.string(forKey: "ComicStudio.reader.room"), "night", "the reader's settings stay")
    }

    func testAFinishedComicIsPartOfTheHistory() {
        let places = ReadingPlaceStore(defaults: defaults)
        places.save(page: 12, edition: "en", for: LibrarySamples.slug(1))
        places.finish(LibrarySamples.slug(1))
        let history = ReadingHistory(defaults: defaults)
        XCTAssertFalse(history.isEmpty)
        history.clear()
        XCTAssertTrue(history.isEmpty)
    }
}
