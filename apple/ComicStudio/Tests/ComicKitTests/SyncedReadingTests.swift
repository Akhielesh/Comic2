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

    /// Opens the comic, a cover and the pages up to `last`, as the reader does. Returns the page it opens at.
    @discardableResult
    private func open(_ number: Int, _ account: SyncedPlace? = nil, linkPage: Int? = nil, linkEdition: String? = nil,
                      of last: Int = 12, at date: Date) -> Int {
        let slug = LibrarySamples.slug(number)
        let start = ReadingStart(linkPage: linkPage, linkEdition: linkEdition, record: store.record(for: slug),
                                 earlierPage: store.plainPage(for: slug), account: account, editions: ["en", "hi"],
                                 defaultEdition: "en", lastPage: { _ in last }, now: date)
        let page = start.page ?? 0
        if start.isFinished {
            store.openAgain(slug, lastPage: last)
        } else {
            store.open(start, at: page, of: Array(0...last), for: slug)
        }
        return page
    }

    func testOnlyAPageThePersonComesToIsANewerPlace() {
        let slug = LibrarySamples.slug(1)
        XCTAssertEqual(store.save(page: 4, edition: "en", for: slug, now: now), now)
        XCTAssertNil(store.save(page: 4, edition: "en", for: slug, now: minutes(5)))
        XCTAssertNil(store.save(page: 4, edition: "hi", for: slug, now: minutes(6)), "another edition of the page")
        XCTAssertEqual(store.record(for: slug)?.readAt, now)
        XCTAssertEqual(store.record(for: slug)?.edition, "hi")
        XCTAssertEqual(store.save(page: 5, edition: "hi", for: slug, now: minutes(7)), minutes(7))
        XCTAssertEqual(store.finish(slug, now: minutes(8)), minutes(8))
        XCTAssertNil(store.finish(slug, now: minutes(9)))
        XCTAssertEqual(store.record(for: slug)?.readAt, minutes(8))
        XCTAssertEqual(store.save(page: 5, edition: "hi", for: slug, now: minutes(10)), minutes(10), "read again")
    }

    func testOpeningAComicWhereItWasLeftIsNoNewerPlace() {
        let slug = LibrarySamples.slug(1)
        store.save(page: 7, edition: "hi", for: slug, now: now)
        XCTAssertEqual(open(1, at: minutes(60)), 7)
        XCTAssertEqual(store.record(for: slug)?.readAt, now)
        XCTAssertEqual(store.record(for: slug)?.edition, "hi")
        XCTAssertEqual(open(1, linkEdition: "en", at: minutes(61)), 7)
        XCTAssertEqual(store.record(for: slug)?.readAt, now, "nor is another edition of it")
    }

    func testAComicOnlyOpenedAtItsCoverHasNoPlaceYet() {
        let slug = LibrarySamples.slug(1)
        XCTAssertEqual(open(1, at: minutes(20)), 0)
        XCTAssertNil(store.record(for: slug)?.readAt)
        // Read on another device before that, and only now known here.
        let elsewhere = place(1, page: 9, at: minutes(10))
        XCTAssertTrue(elsewhere.isNewer(than: store.record(for: slug)))
        XCTAssertNil(store.save(page: 0, edition: "hi", for: slug, now: minutes(21)), "another edition of the cover")
        XCTAssertEqual(open(1, elsewhere, at: minutes(22)), 9)
        store.forget(slug)
        open(1, at: minutes(23))
        XCTAssertEqual(store.save(page: 1, edition: "en", for: slug, now: minutes(24)), minutes(24))
        XCTAssertEqual(open(1, elsewhere, at: minutes(25)), 1, "a page was turned here since")
    }

    func testAComicOpenedAtTheAccountsPlaceIsNoNewerThanThatPlace() {
        let slug = LibrarySamples.slug(1)
        store.save(page: 4, edition: "en", for: slug, now: now)
        XCTAssertEqual(open(1, place(1, page: 9, at: minutes(5), revision: 2), at: minutes(20)), 9)
        XCTAssertEqual(store.record(for: slug)?.readAt, minutes(5))
        XCTAssertEqual(defaults.integer(forKey: ReadingPlaceStore.pageKey(slug)), 9)
        XCTAssertEqual(open(1, place(1, page: 12, at: minutes(10), revision: 3), at: minutes(21)), 0,
                       "finished on another device in between, and not started again by looking")
    }

    func testALinkToAPageIsWhereThePersonIsNow() {
        let slug = LibrarySamples.slug(1)
        open(1, at: now)
        let elsewhere = place(1, page: 9, at: minutes(5))
        XCTAssertEqual(open(1, elsewhere, linkPage: 0, at: minutes(6)), 0, "Start over")
        XCTAssertEqual(store.record(for: slug)?.readAt, minutes(6))
        XCTAssertEqual(open(1, elsewhere, at: minutes(7)), 0, "it holds when the comic was closed on its cover")
        XCTAssertEqual(open(1, elsewhere, linkPage: 0, at: minutes(8)), 0)
        XCTAssertEqual(store.record(for: slug)?.readAt, minutes(8), "also when it was there already")
    }

    func testTheLastPageBesideTheKeptOneIsANewPlace() {
        let slug = LibrarySamples.slug(1)
        XCTAssertNil(store.sawLastPage(12, of: slug, now: now))
        store.save(page: 11, edition: "en", for: slug, now: now)
        XCTAssertEqual(store.sawLastPage(12, of: slug, now: minutes(1)), minutes(1))
        XCTAssertNil(store.sawLastPage(12, of: slug, now: minutes(2)), "drawn again")
        XCTAssertEqual(store.record(for: slug)?.page(in: "en"), 11)
    }

    func testOpeningTheLastSpreadAgainIsNoNewPlace() {
        let slug = LibrarySamples.slug(1)
        store.save(page: 11, edition: "en", isLast: false, for: slug, now: now)
        store.sawLastPage(12, of: slug, now: minutes(1))
        XCTAssertNil(store.sawLastPage(12, of: slug, now: minutes(5)))
        XCTAssertNil(store.save(page: 11, edition: "hi", isLast: false, for: slug, now: minutes(6)))
        XCTAssertNil(store.sawLastPage(12, of: slug, now: minutes(6)), "in another edition")
        XCTAssertEqual(store.record(for: slug)?.readAt, minutes(1))
        XCTAssertEqual(open(1, at: minutes(6)), 0, "the whole comic was read")
        XCTAssertTrue(store.isFinished(slug, account: nil), "it stays read to its end")
        XCTAssertEqual(store.record(for: slug)?.readAt, minutes(1))
        // Started again on another device, as far as the page before the last.
        XCTAssertEqual(open(1, place(1, page: 11, at: minutes(7)), at: minutes(8)), 11)
        XCTAssertEqual(store.sawLastPage(12, of: slug, now: minutes(8)), minutes(8))
    }

    func testAPlaceKeptByAnEarlierVersionIsStillRead() throws {
        let slug = LibrarySamples.slug(1)
        defaults.set(Data(#"{"edition":"hi","pages":{"hi":6},"isFinished":false}"#.utf8),
                     forKey: ReadingPlaceStore.recordKey(slug))
        let record = try XCTUnwrap(store.record(for: slug))
        XCTAssertNil(record.readAt)
        XCTAssertEqual(start(record, nil).page, 6)
        XCTAssertEqual(start(record, place(1, page: 9)).page, 9)
        XCTAssertEqual(open(1, at: now), 6)
        XCTAssertNil(store.record(for: slug)?.readAt, "opening it does not say when it was read")
        XCTAssertEqual(store.save(page: 7, edition: "hi", for: slug, now: now), now, "it has a time from now on")
    }

    func testAPlaceKeptByAnEarlierVersionTakesItsTimeFromTheLibrarysLogOnce() {
        func keep(_ page: Int, in number: Int) {
            let slug = LibrarySamples.slug(number)
            defaults.set(Data(#"{"edition":"en","pages":{"en":\#(page)},"isFinished":false}"#.utf8),
                         forKey: ReadingPlaceStore.recordKey(slug))
            defaults.set(page, forKey: ReadingPlaceStore.pageKey(slug))
        }
        func log(_ number: Int, _ page: Int) -> ReadingLog.Place {
            .init(comic: LibrarySamples.slug(number), page: page, readAt: minutes(-60))
        }
        func time(_ number: Int) -> Date? { store.record(for: LibrarySamples.slug(number))?.readAt }
        keep(20, in: 1)
        keep(6, in: 2)
        store.save(page: 5, edition: "en", for: LibrarySamples.slug(3), now: now)
        store.takeTimes(from: ReadingLog(places: [log(1, 20), log(2, 5), log(3, 5), log(4, 3)]))
        XCTAssertEqual(time(1), minutes(-60))
        XCTAssertEqual(open(1, place(1, page: 3, of: 24, at: minutes(-600)), of: 24, at: now), 20,
                       "an older one from the web")
        XCTAssertEqual(open(1, place(1, page: 22, of: 24, at: minutes(-6)), of: 24, at: now), 22)
        XCTAssertNil(time(2), "turned since the log was written")
        XCTAssertEqual(time(3), now, "its own")
        XCTAssertNil(store.record(for: LibrarySamples.slug(4)))

        // A comic only opened since then has no time either, and never gets one from the log.
        open(5, at: now)
        store.takeTimes(from: ReadingLog(places: [log(5, 0)]))
        XCTAssertNil(time(5))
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
