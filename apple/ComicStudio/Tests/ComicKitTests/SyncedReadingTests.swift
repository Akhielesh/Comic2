import Foundation
import XCTest
@testable import ComicKit

/// The account's reading places: what counts as an answer, which place wins, and whose copy is on the device.
final class SyncedReadingTests: XCTestCase {
    private let suite = "SyncedReadingTests"
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private var defaults: UserDefaults!
    private var store: ReadingPlaceStore { ReadingPlaceStore(defaults: defaults) }

    override func setUp() {
        super.setUp()
        defaults = UserDefaults(suiteName: suite)
        defaults.removePersistentDomain(forName: suite)
    }

    override func tearDown() {
        defaults.removePersistentDomain(forName: suite)
        super.tearDown()
    }

    private func minutes(_ count: Double) -> Date { now.addingTimeInterval(count * 60) }

    private func place(_ number: Int, page: Int, of lastPage: Int = 12, at date: Date? = nil,
                       revision: Int = 1) -> SyncedPlace {
        SyncedPlace(comic: LibrarySamples.slug(number), page: page, lastPage: lastPage, readAt: date ?? now,
                    revision: revision)!
    }

    private func reading(_ json: String) throws -> SyncedReading {
        try SyncedReading(answer: Data(json.utf8))
    }

    private func row(_ number: Int, page: String = "4", lastPage: String = "12", at: String = "1800000000500",
                     revision: String = "3") -> String {
        #"{"slug":"\#(LibrarySamples.slug(number))","page":\#(page),"lastPage":\#(lastPage),"at":\#(at),"revision":\#(revision)}"#
    }

    // MARK: The answer

    func testAnAnswerIsReadAsTheServerGivesIt() throws {
        let answer = try reading(#"{"enabled":true,"epoch":"e1","reads":[\#(row(1)),\#(row(2, page: "12"))]}"#)
        XCTAssertTrue(answer.isOn)
        XCTAssertEqual(answer.epoch, "e1")
        XCTAssertEqual(answer.places, [
            place(1, page: 4, at: now.addingTimeInterval(0.5), revision: 3),
            place(2, page: 12, at: now.addingTimeInterval(0.5), revision: 3)
        ])
        XCTAssertEqual(answer.places.map(\.isAtTheEnd), [false, true])
        XCTAssertEqual(try reading(#"{"enabled":false,"epoch":null,"reads":[]}"#),
                       SyncedReading(isOn: false, epoch: nil, places: []), "somebody who never turned it on")
        XCTAssertEqual(try reading(#"{"enabled":false,"epoch":"e2","reads":[\#(row(1))]}"#),
                       SyncedReading(isOn: false, epoch: "e2", places: []), "off has no places")
    }

    func testAnythingElseIsNoAnswer() {
        for json in [
            "", "null", "[]", "{}", #"{"enabled":true,"epoch":"e1"}"#, #"{"enabled":true,"epoch":null,"reads":[]}"#,
            #"{"enabled":"true","epoch":"e1","reads":[]}"#, #"{"enabled":1,"epoch":"e1","reads":[]}"#,
            #"{"enabled":true,"epoch":7,"reads":[]}"#, #"{"enabled":false,"reads":[]}"#,
            #"{"enabled":true,"epoch":"e1","reads":{}}"#
        ] {
            XCTAssertThrowsError(try reading(json), json)
        }
    }

    func testARowThatIsNoPlaceIsDropped() throws {
        let rows = [
            row(1, page: "0"), row(2, page: "13"), row(3, page: "501", lastPage: "501"), row(4, page: "1.5"),
            row(5, page: #""4""#), row(6, revision: "0"), row(7, at: "0"), row(8, at: "9007199254740992"),
            row(9, lastPage: "null"), "null", "7", #"{"slug":"../../elsewhere","page":1,"lastPage":2,"at":5,"revision":1}"#,
            row(10), row(10, page: "9")
        ]
        let answer = try reading(#"{"enabled":true,"epoch":"e1","reads":[\#(rows.joined(separator: ","))]}"#)
        XCTAssertEqual(answer.places.map(\.comic), [LibrarySamples.slug(10)])
        XCTAssertEqual(answer.places.first?.page, 4, "the first of two for one comic is the newer")
    }

    func testNoMoreThanTwentyFourAreTaken() throws {
        let rows = (1...30).map { row($0) }.joined(separator: ",")
        let answer = try reading(#"{"enabled":true,"epoch":"e1","reads":[\#(rows)]}"#)
        XCTAssertEqual(answer.places.map(\.comic), (1...24).map(LibrarySamples.slug))
    }

    func testAPlaceLastsThirtyDays() {
        let day: TimeInterval = 86_400
        let synced = SyncedReading(isOn: true, epoch: "e1", places: [
            place(1, page: 4, at: now.addingTimeInterval(-29 * day)), place(2, page: 4, at: now.addingTimeInterval(-30 * day))
        ])
        XCTAssertEqual(synced.places(now: now).map(\.comic), [LibrarySamples.slug(1)])
        XCTAssertEqual(SyncedReading(isOn: false, epoch: "e1", places: synced.places).places(now: now), [])
    }

    // MARK: Which place wins

    private func start(_ record: ReadingRecord?, _ account: SyncedPlace?, linkPage: Int? = nil,
                       linkEdition: String? = nil, earlierPage: Int? = nil) -> ReadingStart {
        ReadingStart(linkPage: linkPage, linkEdition: linkEdition, record: record, earlierPage: earlierPage,
                     account: account, editions: ["en", "hi"], defaultEdition: "en")
    }

    private func read(_ page: Int, at date: Date, edition: String = "hi") -> ReadingRecord {
        var record = ReadingRecord()
        record.read(page: page, edition: edition, now: date)
        return record
    }

    func testAComicOpensAtTheNewerPlace() {
        let own = read(4, at: now)
        XCTAssertEqual(start(own, place(1, page: 9, at: minutes(1))).page, 9)
        XCTAssertEqual(start(own, place(1, page: 9, at: minutes(-1))).page, 4)
        XCTAssertEqual(start(own, place(1, page: 9, at: now)).page, 4, "the same moment is what this device sent")
        XCTAssertEqual(start(nil, place(1, page: 9)).page, 9)
        XCTAssertEqual(start(nil, place(1, page: 9), earlierPage: 3).page, 9, "a page without a time is the older one")
        XCTAssertEqual(start(own, nil).page, 4)
    }

    func testTheEditionIsTheDevicesOwn() {
        XCTAssertEqual(start(read(4, at: now), place(1, page: 9, at: minutes(1))).edition, "hi")
        XCTAssertEqual(start(nil, place(1, page: 9)).edition, "en")
    }

    func testALinkWinsOverBothPlaces() {
        let own = read(4, at: now)
        let named = start(own, place(1, page: 9, at: minutes(1)), linkPage: 2, linkEdition: "en")
        XCTAssertEqual(named.page, 2)
        XCTAssertEqual(named.edition, "en")
        XCTAssertEqual(start(own, place(1, page: 12, at: minutes(1)), linkPage: 2).page, 2)
        XCTAssertEqual(start(own, place(1, page: 9, at: minutes(1)), linkEdition: "en").page, 9)
    }

    func testAComicFinishedElsewhereOpensAtItsBeginningAndStaysFinished() {
        let elsewhere = start(read(4, at: now), place(1, page: 12, at: minutes(1)))
        XCTAssertNil(elsewhere.page)
        XCTAssertTrue(elsewhere.isFinished)

        var own = read(12, at: now)
        own.finish(now: minutes(1))
        XCTAssertTrue(start(own, place(1, page: 12, at: minutes(1))).isFinished)
        XCTAssertNil(start(own, place(1, page: 12, at: minutes(1))).page)
        let again = start(own, place(1, page: 3, at: minutes(2)))
        XCTAssertEqual(again.page, 3, "started again on another device")
        XCTAssertFalse(again.isFinished)
        XCTAssertFalse(start(read(4, at: minutes(2)), place(1, page: 12, at: minutes(1))).isFinished)
    }

    func testTheStoreKnowsAComicFinishedOnAnyDevice() {
        let slug = LibrarySamples.slug(1)
        XCTAssertFalse(store.isFinished(slug, account: nil))
        XCTAssertTrue(store.isFinished(slug, account: place(1, page: 12)))
        store.save(page: 2, edition: "en", for: slug, now: minutes(1))
        XCTAssertFalse(store.isFinished(slug, account: place(1, page: 12)), "started again here since")
        store.finish(slug, now: minutes(2))
        XCTAssertTrue(store.isFinished(slug, account: place(1, page: 5, at: minutes(1))))
        XCTAssertFalse(store.isFinished(slug, account: place(1, page: 5, at: minutes(3))))
    }

    // MARK: When this device's own place was reached

    func testOpeningAComicWhereItWasLeftIsNoNewerPlace() {
        let slug = LibrarySamples.slug(1)
        XCTAssertEqual(store.save(page: 4, edition: "en", for: slug, now: now), now)
        XCTAssertEqual(store.save(page: 4, edition: "en", for: slug, now: minutes(5)), now)
        XCTAssertEqual(store.save(page: 4, edition: "hi", for: slug, now: minutes(6)), now, "another edition of the page")
        XCTAssertEqual(store.save(page: 5, edition: "hi", for: slug, now: minutes(7)), minutes(7))
        XCTAssertEqual(store.finish(slug, now: minutes(8)), minutes(8))
        XCTAssertEqual(store.finish(slug, now: minutes(9)), minutes(8))
        XCTAssertEqual(store.save(page: 5, edition: "hi", for: slug, now: minutes(10)), minutes(10), "read again")
    }

    func testTheLastPageBesideTheKeptOneIsANewPlace() {
        let slug = LibrarySamples.slug(1)
        XCTAssertNil(store.sawLastPage(12, of: slug, now: now))
        store.save(page: 11, edition: "en", for: slug, now: now)
        XCTAssertEqual(store.sawLastPage(12, of: slug, now: minutes(1)), minutes(1))
        XCTAssertEqual(store.sawLastPage(12, of: slug, now: minutes(2)), minutes(1), "drawn again")
        XCTAssertEqual(store.record(for: slug)?.page(in: "en"), 11)
    }

    func testAPlaceKeptByAnEarlierVersionIsStillRead() throws {
        let slug = LibrarySamples.slug(1)
        defaults.set(Data(#"{"edition":"hi","pages":{"hi":6},"isFinished":false}"#.utf8),
                     forKey: ReadingPlaceStore.recordKey(slug))
        let record = try XCTUnwrap(store.record(for: slug))
        XCTAssertNil(record.readAt)
        XCTAssertEqual(start(record, nil).page, 6)
        XCTAssertEqual(start(record, place(1, page: 9)).page, 9)
        XCTAssertEqual(store.save(page: 6, edition: "hi", for: slug, now: now), now, "it has a time from now on")
    }

    // MARK: Continue reading

    private func log(_ pages: [Int: Int], at date: Date) -> ReadingLog {
        var log = ReadingLog()
        for (number, page) in pages {
            store.save(page: page, edition: "en", for: LibrarySamples.slug(number), now: date)
        }
        log.note(Dictionary(uniqueKeysWithValues: pages.map { (LibrarySamples.slug($0.key), $0.value) }), now: date)
        return log
    }

    private func merged(_ log: ReadingLog, _ places: [SyncedPlace]) -> ReadingLog {
        log.with(places) { store.record(for: $0) }
    }

    func testContinueReadingHasTheNewerPlaceOfEachComic() {
        let catalog = LibraryCatalog(originals: (1...4).map { LibrarySamples.comic($0) })
        let own = log([1: 4, 2: 5], at: now)
        let both = merged(own, [place(3, page: 7, at: minutes(3)), place(1, page: 9, at: minutes(2)),
                                place(2, page: 2, at: minutes(-2))])
        XCTAssertEqual(both.unfinished(in: catalog, now: minutes(4)).map(\.comic.id),
                       [3, 1, 2].map(LibrarySamples.slug))
        XCTAssertEqual(both.unfinishedPage(of: LibrarySamples.comic(1)), 9)
        XCTAssertEqual(both.unfinishedPage(of: LibrarySamples.comic(2)), 5)
        XCTAssertEqual(own.unfinishedPage(of: LibrarySamples.comic(1)), 4, "the device's own log stays its own")
        XCTAssertEqual(merged(own, []), own)
    }

    func testAComicFinishedOnEitherSideIsNotOneToContinue() {
        let catalog = LibraryCatalog(originals: (1...3).map { LibrarySamples.comic($0, pages: nil) })
        let own = log([1: 4, 2: 12], at: now)
        store.finish(LibrarySamples.slug(2), now: minutes(1))
        var closed = own
        closed.note([LibrarySamples.slug(1): 4], now: minutes(1))
        // The first was finished on another device; the second here, after its place had been sent from page 5.
        let both = merged(closed, [place(1, page: 12, at: minutes(2)), place(2, page: 5, at: now)])
        XCTAssertEqual(both.unfinished(in: catalog, now: minutes(3)).map(\.comic.id), [])
        XCTAssertTrue(both.isAtTheEnd(of: LibrarySamples.comic(1, pages: nil)))
    }

    func testAPlaceInAComicThisDeviceDoesNotKnowShowsNothing() {
        let catalog = LibraryCatalog(originals: [LibrarySamples.comic(1)])
        let both = merged(ReadingLog(), [place(9, page: 4)])
        XCTAssertTrue(both.unfinished(in: catalog, now: now).isEmpty)
        XCTAssertTrue(both.unconfirmed(in: catalog, now: now).isEmpty, "and nothing is asked for it")
    }

    func testAHiddenComicStaysHidden() {
        let catalog = LibraryCatalog(originals: [LibrarySamples.comic(1)])
        let both = merged(ReadingLog(), [place(1, page: 4)])
        XCTAssertEqual(both.unfinished(in: catalog, now: now).count, 1)
        let hidden: Set<String> = [LibrarySamples.slug(1)]
        XCTAssertTrue(both.without(hidden).unfinished(in: catalog.without(hidden), now: now).isEmpty)
    }

    // MARK: The copy on the device

    private func file() -> SyncedReadingFile {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("SyncedReadingTests-" + UUID().uuidString)
        addTeardownBlock { try? FileManager.default.removeItem(at: folder) }
        return SyncedReadingFile(folder: folder)
    }

    func testTheCopyIsThereAtTheNextLaunchForItsPersonOnly() {
        let file = file()
        XCTAssertNil(file.read(for: "mira").reading)
        let kept = ReadingSync(reading: SyncedReading(isOn: true, epoch: "e1", places: [place(1, page: 4)]), readAt: now)
        file.write(kept, for: "mira")
        XCTAssertEqual(file.read(for: "mira"), kept)
        XCTAssertEqual(file.read(for: "ravi"), ReadingSync())
        XCTAssertEqual(file.read(for: "mira"), ReadingSync(), "it went when somebody else asked")
    }

    func testSigningOutWipesTheCopyAndLeavesTheDevicesOwnPlaces() {
        let file = file()
        store.save(page: 4, edition: "en", for: LibrarySamples.slug(1), now: now)
        file.write(ReadingSync(reading: SyncedReading(isOn: true, epoch: "e1", places: [place(1, page: 9)]), readAt: now),
                   for: "mira")
        file.wipe()
        XCTAssertEqual(file.read(for: "mira"), ReadingSync())
        XCTAssertEqual(store.record(for: LibrarySamples.slug(1))?.page(in: "en"), 4)
        file.wipe()
    }
}
