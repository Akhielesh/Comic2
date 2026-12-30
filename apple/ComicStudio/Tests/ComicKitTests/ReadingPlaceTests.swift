import Foundation
import XCTest
@testable import ComicKit

/// The place kept per comic and edition, and where a comic opens.
final class ReadingPlaceTests: XCTestCase {
    private let suite = "ReadingPlaceTests"
    private let slug = "Ab3dEf6hIj9kLm2nP"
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

    func testEachEditionKeepsItsOwnPlace() {
        var record = ReadingRecord()
        record.read(page: 4, edition: "en")
        XCTAssertEqual(record.page(in: "hi"), 4, "a new edition carries on from the page being read")
        record.read(page: 9, edition: "hi")
        XCTAssertEqual(record.page(in: "en"), 4)
        XCTAssertEqual(record.page(in: "hi"), 9)
        XCTAssertEqual(record.edition, "hi")
    }

    func testAFinishedComicOpensFromItsBeginningUntilItIsReadAgain() {
        var record = ReadingRecord()
        record.read(page: 12, edition: "en")
        record.finish()
        XCTAssertNil(record.page(in: "en"))
        record.read(page: 2, edition: "en")
        XCTAssertEqual(record.page(in: "en"), 2)
        XCTAssertFalse(record.isFinished)
    }

    func testTheStoreKeepsTheEarlierKeyInStep() {
        let store = ReadingPlaceStore(defaults: defaults)
        defaults.set(7, forKey: "ComicStudio.publication.page." + slug)
        XCTAssertNil(store.record(for: slug))
        XCTAssertEqual(store.earlierPage(for: slug), 7)

        store.save(page: 3, edition: "te", for: slug)
        XCTAssertEqual(store.record(for: slug)?.page(in: "te"), 3)
        XCTAssertNil(store.earlierPage(for: slug))
        XCTAssertEqual(defaults.integer(forKey: "ComicStudio.publication.page." + slug), 3)

        store.finish(slug)
        XCTAssertEqual(store.record(for: slug)?.isFinished, true)
        XCTAssertNil(defaults.object(forKey: "ComicStudio.publication.page." + slug), "nothing is left to continue")
        XCTAssertNil(store.earlierPage(for: slug))
        store.save(page: 2, edition: "te", for: slug)
        XCTAssertEqual(defaults.integer(forKey: "ComicStudio.publication.page." + slug), 2, "read again")
        store.forget(slug)
        XCTAssertNil(store.record(for: slug))
        XCTAssertNil(store.earlierPage(for: slug))
    }

    func testFinishingAComicThatWasNeverKeptWritesNothing() {
        let store = ReadingPlaceStore(defaults: defaults)
        store.finish(slug)
        store.sawLastPage(20, of: slug)
        XCTAssertNil(store.record(for: slug))
        XCTAssertNil(defaults.object(forKey: "ComicStudio.publication.page." + slug))
    }

    func testALastPageSeenInASpreadLeavesContinueReadingButNotThePlace() {
        let store = ReadingPlaceStore(defaults: defaults)
        store.save(page: 19, edition: "en", for: slug)
        store.sawLastPage(20, of: slug)
        XCTAssertEqual(defaults.object(forKey: "ComicStudio.publication.page." + slug) as? Int, 20)
        XCTAssertEqual(store.record(for: slug)?.page(in: "en"), 19, "the comic still opens at the page it was on")

        store.save(page: 17, edition: "en", for: slug)
        XCTAssertEqual(defaults.integer(forKey: "ComicStudio.publication.page." + slug), 17, "turned back")

        store.finish(slug)
        store.sawLastPage(20, of: slug)
        XCTAssertNil(defaults.object(forKey: "ComicStudio.publication.page." + slug), "looked at again, not begun again")
    }

    func testATurnTakenBackLeavesThePlaceOfAComicThatIsOnlyLookedAt() {
        let store = ReadingPlaceStore(defaults: defaults)
        let yesterday = Date(timeIntervalSince1970: 1_800_000_000.25)
        store.save(page: 3, edition: "hi", for: slug, now: yesterday)
        store.save(page: 12, edition: "en", for: slug, now: yesterday)
        let before = store.record(for: slug), kept = store.kept(of: slug)
        // Look inside has opened page 3, and a first tap at the side turns to page 4.
        store.save(page: 4, edition: "en", for: slug)
        store.putBack(kept, of: slug)
        XCTAssertEqual(store.record(for: slug), before)
        XCTAssertEqual(store.record(for: slug)?.readAt, yesterday)
        XCTAssertEqual(defaults.object(forKey: ReadingPlaceStore.pageKey(slug)) as? Int, 12)
    }

    func testATurnTakenBackLeavesAFinishedComicFinished() {
        let store = ReadingPlaceStore(defaults: defaults)
        store.save(page: 12, edition: "en", for: slug)
        store.finish(slug)
        let before = store.record(for: slug), kept = store.kept(of: slug)
        store.save(page: 2, edition: "en", for: slug)
        XCTAssertFalse(store.isFinished(slug, account: nil))
        store.putBack(kept, of: slug)
        XCTAssertEqual(store.record(for: slug), before)
        XCTAssertTrue(store.isFinished(slug, account: nil))
        XCTAssertNil(defaults.object(forKey: ReadingPlaceStore.pageKey(slug)), "nothing is left to continue")
    }

    func testATurnTakenBackLeavesNothingWhereNothingWasKept() {
        let store = ReadingPlaceStore(defaults: defaults)
        let none = store.kept(of: slug)
        store.save(page: 4, edition: "en", for: slug)
        store.putBack(none, of: slug)
        XCTAssertNil(store.record(for: slug))
        XCTAssertNil(defaults.object(forKey: ReadingPlaceStore.pageKey(slug)))
        // The last spread, whose second page counts as read, and the page an earlier version kept.
        store.save(page: 11, edition: "en", for: slug)
        store.sawLastPage(12, of: slug)
        let spread = store.kept(of: slug)
        store.finish(slug)
        store.putBack(spread, of: slug)
        XCTAssertEqual(store.record(for: slug)?.page(in: "en"), 11)
        XCTAssertNil(store.sawLastPage(12, of: slug), "it was seen before")
        store.forget(slug)
        defaults.set(7, forKey: ReadingPlaceStore.pageKey(slug))
        let earlier = store.kept(of: slug)
        store.save(page: 8, edition: "en", for: slug)
        store.putBack(earlier, of: slug)
        XCTAssertEqual(store.earlierPage(for: slug), 7)
    }

    func testTheLinkWinsThenTheSavedPlaceThenThePublication() {
        var record = ReadingRecord()
        record.read(page: 5, edition: "hi")
        func start(page: Int?, edition: String?, record: ReadingRecord?, earlier: Int? = nil) -> ReadingStart {
            ReadingStart(linkPage: page, linkEdition: edition, record: record, earlierPage: earlier,
                         editions: ["en", "hi"], defaultEdition: "en")
        }
        let linked = start(page: 2, edition: "en", record: record)
        XCTAssertEqual(linked.edition, "en")
        XCTAssertEqual(linked.page, 2)
        let resumed = start(page: nil, edition: nil, record: record)
        XCTAssertEqual(resumed.edition, "hi", "the edition read last")
        XCTAssertEqual(resumed.page, 5)
        let earlier = start(page: nil, edition: nil, record: nil, earlier: 7)
        XCTAssertEqual(earlier.edition, "en")
        XCTAssertEqual(earlier.page, 7)
        XCTAssertNil(start(page: nil, edition: nil, record: nil).page)
        record.finish()
        XCTAssertNil(start(page: nil, edition: nil, record: record, earlier: 7).page)
    }

    func testAnEditionThatWasWithdrawnFallsBackToTheDefault() {
        var record = ReadingRecord()
        record.read(page: 5, edition: "te")
        let start = ReadingStart(linkPage: nil, linkEdition: nil, record: record, earlierPage: nil,
                                 editions: ["en", "hi"], defaultEdition: "en")
        XCTAssertEqual(start.edition, "en")
        XCTAssertEqual(start.page, 5, "the page stays where it was")
    }
}
