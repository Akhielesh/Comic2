import Foundation
import XCTest
@testable import ComicKit

/// A comic read to its end: when it counts as one, how it opens again, and what the Library shows of it.
final class ReadComicTests: XCTestCase {
    private let suite = "ReadComicTests"
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private let slug = LibrarySamples.slug(1)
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

    private func account(page: Int, of last: Int = 12, at date: Date, comic: String? = nil) -> SyncedPlace {
        SyncedPlace(comic: comic ?? slug, page: page, lastPage: last, readAt: date, revision: 1)!
    }

    // MARK: The reader

    /// The person turns to a page of a comic with a cover and `last` pages.
    @discardableResult
    private func turn(to page: Int, of last: Int = 12, edition: String = "en", at date: Date) -> Date? {
        store.save(page: page, edition: edition, isLast: page == last, for: slug, now: date)
    }

    /// Opens the comic as the reader does; nil opens where the publication starts.
    @discardableResult
    private func open(of last: Int = 12, linkPage: Int? = nil, linkEdition: String? = nil,
                      account: SyncedPlace? = nil, at date: Date) -> Int? {
        let start = ReadingStart(linkPage: linkPage, linkEdition: linkEdition, record: store.record(for: slug),
                                 earlierPage: store.plainPage(for: slug), account: account, editions: ["en", "hi"],
                                 defaultEdition: "en", lastPage: { _ in last }, now: date)
        if start.isFinished {
            store.openAgain(slug, lastPage: last)
        } else {
            store.open(start, at: start.page ?? 0, of: Array(0...last), for: slug)
        }
        return start.page
    }

    /// A record as the version before wrote it.
    private func keepEarlier(page: Int, plain: Int? = nil, in slug: String? = nil) {
        let slug = slug ?? self.slug
        defaults.set(Data(#"{"edition":"en","pages":{"en":\#(page)},"isFinished":false,"readAt":700000000}"#.utf8),
                     forKey: ReadingPlaceStore.recordKey(slug))
        defaults.set(plain ?? page, forKey: ReadingPlaceStore.pageKey(slug))
    }

    func testAComicClosedOnItsLastPageOpensAtItsBeginningAndIsRead() {
        turn(to: 11, at: now)
        XCTAssertFalse(store.isFinished(slug, account: nil))
        XCTAssertEqual(turn(to: 12, at: minutes(1)), minutes(1))
        XCTAssertTrue(store.isFinished(slug, account: nil))
        XCTAssertNil(open(at: minutes(60)))
        XCTAssertTrue(store.isFinished(slug, account: nil), "looking at its cover does not start it again")
        XCTAssertEqual(store.record(for: slug)?.readAt, minutes(1), "nothing looks newer than it is")
        XCTAssertNil(store.plainPage(for: slug), "nothing is left to continue")
    }

    func testTheSameAfterASpreadThatShowedTheLastPage() {
        turn(to: 11, at: now)
        XCTAssertEqual(store.sawLastPage(12, of: slug, now: minutes(1)), minutes(1))
        XCTAssertTrue(store.isFinished(slug, account: nil))
        XCTAssertNil(turn(to: 11, edition: "hi", at: minutes(2)), "the same spread in another edition")
        XCTAssertTrue(store.isFinished(slug, account: nil))
        XCTAssertNil(open(at: minutes(60)))
        XCTAssertEqual(store.record(for: slug)?.readAt, minutes(1))
    }

    func testTurningBackFromTheLastPageTakesTheEndAway() {
        turn(to: 12, at: now)
        turn(to: 11, at: minutes(1))
        XCTAssertFalse(store.isFinished(slug, account: nil))
        XCTAssertEqual(open(at: minutes(2)), 11)
        store.sawLastPage(12, of: slug, now: minutes(3))
        turn(to: 9, at: minutes(4))
        XCTAssertFalse(store.isFinished(slug, account: nil))
    }

    func testAReadComicIsStartedAgainByAPageTurn() {
        turn(to: 12, at: now)
        open(at: minutes(1))
        XCTAssertEqual(turn(to: 1, at: minutes(2)), minutes(2))
        XCTAssertFalse(store.isFinished(slug, account: nil))
        XCTAssertEqual(open(at: minutes(3)), 1)
        // Straight to the last page again, which is where it was left before.
        turn(to: 12, at: minutes(4))
        open(at: minutes(5))
        XCTAssertEqual(turn(to: 12, at: minutes(6)), minutes(6), "a newer place, for the other devices too")
        XCTAssertTrue(store.isFinished(slug, account: nil))
    }

    func testAnotherEditionOfAReadComicOpensAtItsBeginning() {
        turn(to: 4, edition: "hi", at: now)
        turn(to: 12, at: minutes(1))
        XCTAssertNil(open(linkEdition: "hi", at: minutes(2)))
        XCTAssertTrue(store.isFinished(slug, account: nil))
    }

    func testChoosingAnotherEditionOfAReadComicLeavesItRead() throws {
        turn(to: 12, at: now)
        open(at: minutes(1))
        let before = try XCTUnwrap(store.record(for: slug))
        store.choose(edition: "hi", for: slug)
        let after = try XCTUnwrap(store.record(for: slug))
        XCTAssertEqual(after.edition, "hi")
        XCTAssertTrue(after.isFinished)
        XCTAssertEqual(after.readAt, before.readAt, "no newer place, here or for the other devices")
        XCTAssertNil(store.plainPage(for: slug))
        XCTAssertTrue(shown(LibrarySamples.comic(1)).isRead)
        XCTAssertNil(open(at: minutes(2)))
        XCTAssertEqual(turn(to: 1, edition: "hi", at: minutes(3)), minutes(3))
        XCTAssertFalse(store.isFinished(slug, account: nil), "turning a page starts it again")
    }

    func testChoosingAnotherEditionKeepsThePlaceAndTheEndThatWasReached() {
        turn(to: 4, at: now)
        store.choose(edition: "hi", for: slug)
        XCTAssertEqual(store.record(for: slug)?.edition, "hi")
        XCTAssertEqual(store.record(for: slug)?.readAt, now)
        XCTAssertEqual(open(at: minutes(1)), 4)
        XCTAssertNil(turn(to: 4, edition: "hi", at: minutes(2)), "it is the same page")
        // The page before the last, with the last one beside it.
        turn(to: 11, edition: "hi", at: minutes(3))
        store.sawLastPage(12, of: slug, now: minutes(4))
        store.choose(edition: "en", for: slug)
        XCTAssertTrue(store.isFinished(slug, account: nil))
        XCTAssertEqual(store.record(for: slug)?.readAt, minutes(4))
        XCTAssertEqual(store.plainPage(for: slug), 12)
    }

    func testChoosingAnEditionLeavesTheEndOnAnotherDeviceAlone() {
        let end = account(page: 12, at: minutes(5))
        open(account: end, at: minutes(6))
        store.choose(edition: "hi", for: slug)
        XCTAssertNil(store.record(for: slug), "nothing of it was read here")
        XCTAssertTrue(store.isFinished(slug, account: end))
        // With a place of its own here, from before.
        turn(to: 4, at: now)
        open(account: end, at: minutes(7))
        store.choose(edition: "hi", for: slug)
        XCTAssertTrue(store.isFinished(slug, account: end))
        XCTAssertTrue(shown(LibrarySamples.comic(1), account: [end]).isRead)
        XCTAssertEqual(open(at: minutes(8)), 4, "after signing out")
        XCTAssertEqual(store.record(for: slug)?.edition, "hi")
    }

    func testALinkToAPageWinsAndTheComicStaysReadUntilAPageIsTurned() {
        turn(to: 12, at: now)
        XCTAssertEqual(open(linkPage: 5, at: minutes(1)), 5)
        XCTAssertTrue(store.isFinished(slug, account: nil))
        turn(to: 6, at: minutes(2))
        XCTAssertFalse(store.isFinished(slug, account: nil))
    }

    func testOnlyOpeningAComicDoesNotReadItUnlessItHasOnePage() {
        open(linkPage: 12, at: now)
        XCTAssertNil(store.record(for: slug)?.endReached, "a link to the last page is not said to be the end")
        store.forget(slug)
        open(of: 0, at: now)
        XCTAssertEqual(store.record(for: slug)?.endReached, true, "there is no page to turn to")
        store.forget(slug)
        open(at: now)
        XCTAssertEqual(store.record(for: slug)?.endReached, false)
    }

    func testAComicThatGrewIsStillReadAndOpensAtItsBeginning() {
        turn(to: 12, of: 12, at: now)
        XCTAssertTrue(shown(LibrarySamples.comic(1, pages: 14)).isRead)
        XCTAssertNil(open(of: 14, at: minutes(1)))
        XCTAssertTrue(shown(LibrarySamples.comic(1, pages: 14)).isRead)
        // The other way round: the Library's copy still counts 12, and the person is on the 13th of 14.
        turn(to: 13, of: 14, at: minutes(2))
        let grown = shown(LibrarySamples.comic(1, pages: 12))
        XCTAssertFalse(grown.isRead)
        XCTAssertEqual(grown.page, 13)
        XCTAssertEqual(grown.progress, "Page 13", "the count that is not true any more is left out")
        XCTAssertNil(grown.fraction)
    }

    func testARecordOfTheVersionBeforeIsMeasuredByTheOpenedBook() {
        keepEarlier(page: 12)
        XCTAssertNil(open(at: now))
        XCTAssertTrue(store.isFinished(slug, account: nil))
        XCTAssertEqual(store.record(for: slug)?.readAt, Date(timeIntervalSinceReferenceDate: 700_000_000))
        // The page before the last, with the last one beside it.
        keepEarlier(page: 11, plain: 12)
        XCTAssertNil(open(at: now))
        XCTAssertTrue(store.isFinished(slug, account: nil))
        keepEarlier(page: 5)
        XCTAssertEqual(open(at: now), 5)
        XCTAssertFalse(store.isFinished(slug, account: nil))
        // It was on the last page of a book that has grown since.
        keepEarlier(page: 12)
        XCTAssertEqual(open(of: 14, at: now), 12)
        // An even earlier version kept the number alone.
        store.forget(slug)
        defaults.set(12, forKey: ReadingPlaceStore.pageKey(slug))
        XCTAssertNil(open(at: now))
        XCTAssertTrue(store.isFinished(slug, account: nil))
    }

    func testThisDeviceAndTheAccountAgreeOnTheEnd() {
        turn(to: 12, at: now)
        let here = ReadingStart(linkPage: nil, linkEdition: nil, record: store.record(for: slug), earlierPage: 12,
                                editions: ["en"], defaultEdition: "en", lastPage: { _ in 12 })
        let elsewhere = ReadingStart(linkPage: nil, linkEdition: nil, record: nil, earlierPage: nil,
                                     account: account(page: 12, at: now), editions: ["en"], defaultEdition: "en",
                                     lastPage: { _ in 12 })
        XCTAssertEqual(here, elsewhere)
        // Started again on another device since.
        let again = account(page: 5, at: minutes(5))
        XCTAssertFalse(store.isFinished(slug, account: again))
        XCTAssertFalse(shown(LibrarySamples.comic(1), account: [again]).isRead)
        XCTAssertEqual(open(account: again, at: minutes(6)), 5)
    }

    func testTheEndOnAnotherDeviceLeavesThisDevicesPlaceAlone() {
        turn(to: 4, at: now)
        let end = account(page: 12, at: minutes(5))
        XCTAssertTrue(shown(LibrarySamples.comic(1), account: [end]).isRead)
        XCTAssertNil(open(account: end, at: minutes(6)))
        XCTAssertEqual(store.plainPage(for: slug), 4)
        XCTAssertEqual(open(at: minutes(7)), 4, "after signing out")
    }

    // MARK: The Library

    /// What the Library shows of a comic, with the reader's records and the account's places as they are now.
    private func shown(_ comic: LibraryComic, account: [SyncedPlace] = [])
        -> (isRead: Bool, page: Int?, progress: String?, fraction: Double?) {
        var log = ReadingLog()
        log.note(store.plainPage(for: slug).map { [slug: $0] } ?? [:], now: now)
        let record = store.record(for: slug)
        let both = log.with(account) { $0 == slug ? record : nil }
        let read = both.read(account: account, records: record.map { [slug: $0] } ?? [:]) { _ in comic }
        let shelf = both.unfinished(in: LibraryCatalog(members: [comic]), now: now).first
        return (read.contains(slug), both.unfinishedPage(of: comic), shelf?.progress, shelf?.fraction)
    }

    func testTheCatalogsPageCountOnlyMeasuresAPlaceFromBefore() {
        let comic = LibrarySamples.comic(1, pages: 12)
        keepEarlier(page: 12)
        XCTAssertTrue(shown(comic).isRead)
        keepEarlier(page: 11)
        XCTAssertFalse(shown(comic).isRead)
        XCTAssertEqual(shown(comic).page, 11)
        XCTAssertFalse(shown(LibrarySamples.comic(1, pages: nil)).isRead)
        // The account knows its own last page.
        let grown = account(page: 12, of: 14, at: minutes(1))
        XCTAssertFalse(shown(comic, account: [grown]).isRead)
        XCTAssertEqual(shown(comic, account: [grown]).page, 12)
    }

    func testAFinishedComicHasTheMarkUntilItIsForgotten() {
        turn(to: 12, at: now)
        store.finish(slug, now: minutes(1))
        XCTAssertTrue(shown(LibrarySamples.comic(1)).isRead)
        store.forget(slug)
        XCTAssertFalse(shown(LibrarySamples.comic(1)).isRead)
    }

    func testTheButtonSaysWhatItDoes() {
        XCTAssertEqual(ComicPageFacts.readTitle(savedPage: nil, isRead: false), "Read")
        XCTAssertEqual(ComicPageFacts.readTitle(savedPage: 4, isRead: false), "Continue from page 4")
        XCTAssertEqual(ComicPageFacts.readTitle(savedPage: nil, isRead: true), "Read again")
        XCTAssertEqual(ComicPageFacts.shortReadTitle(savedPage: 4, isRead: false), "Continue")
        XCTAssertEqual(ComicPageFacts.shortReadTitle(savedPage: nil, isRead: true), "Read again")
        XCTAssertEqual(ComicPageFacts.readTitle(issue: 3), "Read Issue 3")
    }

    // MARK: What its series goes on with

    /// The comic is the first issue of a series with a second one.
    private func offered(_ log: ReadingLog = ReadingLog(), account: [SyncedPlace] = [], at date: Date) -> [Date] {
        let series = LibrarySeries(id: LibrarySamples.slug(50), title: "Night Market", isCollection: false,
                                   issues: (1...2).map { .init(comic: LibrarySamples.slug($0), number: $0) })
        let records = [slug, LibrarySamples.slug(2)].reduce(into: [:]) { $0[$1] = store.record(for: $1) }
        return NextIssue.offers(in: LibraryCatalog(members: catalog.members, series: [series]), reading: log,
                                finishedAt: NextIssue.finishes(account: account, records: records), filter: .all,
                                now: date).map(\.date)
    }

    func testAFinishedIssueThatIsOnlyOpenedAgainDoesNotMoveItsOffer() {
        turn(to: 12, at: now)
        XCTAssertEqual(offered(at: minutes(1)), [now], "closed on its last page")
        store.finish(slug, now: minutes(2))
        XCTAssertEqual(offered(at: minutes(3)), [minutes(2)])

        var log = ReadingLog()
        log.remove(LibrarySamples.slug(2), now: minutes(4))
        XCTAssertTrue(offered(log, at: minutes(5)).isEmpty)
        open(at: minutes(30))
        log.opened(LibrarySamples.comic(1), now: minutes(30))
        XCTAssertEqual(offered(at: minutes(31)), [minutes(2)], "opened is not read")
        XCTAssertTrue(offered(log, at: minutes(31)).isEmpty, "nor does it bring back what was taken off")

        turn(to: 1, at: minutes(32))
        XCTAssertTrue(offered(at: minutes(33)).isEmpty, "it is being read again")
        turn(to: 12, at: minutes(40))
        XCTAssertEqual(offered(log, at: minutes(41)), [minutes(40)], "and finished later than the offer was taken off")
    }

    func testTheNewerPlaceSaysWhenAnIssueWasFinished() {
        let there = account(page: 12, at: minutes(5))
        XCTAssertEqual(offered(account: [there], at: minutes(60)), [minutes(5)], "on another device")
        turn(to: 12, at: now)
        XCTAssertEqual(offered(account: [there], at: minutes(60)), [minutes(5)])
        XCTAssertEqual(offered(account: [account(page: 12, at: now)], at: minutes(60)), [now], "the page this device sent")
        XCTAssertEqual(offered(account: [account(page: 12, at: minutes(-5))], at: minutes(60)), [now])
        XCTAssertTrue(offered(account: [account(page: 3, at: minutes(5))], at: minutes(60)).isEmpty,
                      "started again elsewhere")
        let second = account(page: 4, at: minutes(6), comic: LibrarySamples.slug(2))
        XCTAssertTrue(offered(ReadingLog().with([second]) { _ in nil }, account: [there, second], at: minutes(60)).isEmpty,
                      "the next one was begun there too")
    }

    func testAnIssueFinishedBeforeTimesWereKeptOffersNothing() {
        defaults.set(Data(#"{"edition":"en","pages":{"en":12},"isFinished":true}"#.utf8),
                     forKey: ReadingPlaceStore.recordKey(slug))
        XCTAssertNil(store.record(for: slug)?.readAt)
        XCTAssertTrue(offered(at: now).isEmpty)
        turn(to: 12, at: now)
        store.finish(LibrarySamples.slug(2), now: now)
        XCTAssertEqual(offered(at: minutes(1)), [now], "nothing is kept of the second one")
    }

    // MARK: Taken off Continue reading

    private let catalog = LibraryCatalog(members: (1...3).map { LibrarySamples.comic($0) })

    /// The third comic was read last, the first longest ago.
    private var log: ReadingLog {
        ReadingLog(places: [3, 2, 1].map {
            .init(comic: LibrarySamples.slug($0), page: 4, readAt: minutes(Double($0)))
        })
    }

    private func onShelf(_ log: ReadingLog, _ catalog: LibraryCatalog? = nil) -> [Int] {
        let ids = log.unfinished(in: catalog ?? self.catalog, now: minutes(60)).map(\.comic.id)
        return ids.compactMap { id in (1...3).first { LibrarySamples.slug($0) == id } }
    }

    private let pages = [LibrarySamples.slug(1): 4, LibrarySamples.slug(2): 4, LibrarySamples.slug(3): 4]

    func testARemovedComicStaysAwayAndKeepsItsPlace() throws {
        var log = log
        log.remove(LibrarySamples.slug(2), now: minutes(10))
        XCTAssertEqual(onShelf(log), [3, 1])
        XCTAssertEqual(log.unfinishedPage(of: LibrarySamples.comic(2)), 4, "its own page still offers it")

        log = try JSONDecoder().decode(ReadingLog.self, from: JSONEncoder().encode(log))
        log.note(pages, now: minutes(20))
        XCTAssertEqual(onShelf(log), [3, 1], "after a restart")
        let known = account(page: 4, at: minutes(2), comic: LibrarySamples.slug(2))
        let merged = log.with([known]) { _ in nil }
        XCTAssertEqual(onShelf(merged), [3, 1], "after an account refresh")
        XCTAssertEqual(onShelf(merged.without([LibrarySamples.slug(3)])), [3, 1], "and with a comic hidden")
        XCTAssertEqual(onShelf(merged, LibraryCatalog(originals: [LibrarySamples.comic(9)], members: catalog.members)),
                       [3, 1], "after a catalog refresh")
        XCTAssertNil(LibraryShelves.featured(in: LibraryCatalog(originals: [LibrarySamples.comic(2, isOriginal: true)]),
                                             reading: log, finished: [], filter: .all, day: 0, now: minutes(60)),
                     "nor does it come back as the comic the Library opens with")
    }

    func testARemovedComicComesBackWhenItIsReadLater() {
        var log = log
        log.remove(LibrarySamples.slug(2), now: minutes(10))
        log.looked(at: LibrarySamples.comic(2))
        XCTAssertEqual(onShelf(log), [3, 1], "a look inside is not reading")
        var turned = log
        turned.note(pages.merging([LibrarySamples.slug(2): 5]) { $1 }, now: minutes(20))
        XCTAssertEqual(turned.unfinished(in: catalog, now: minutes(60)).map(\.comic.id),
                       [2, 3, 1].map(LibrarySamples.slug))
        log.opened(LibrarySamples.comic(2), now: minutes(20))
        XCTAssertEqual(onShelf(log), [2, 3, 1])
        let elsewhere = account(page: 7, at: minutes(20), comic: LibrarySamples.slug(1))
        log.remove(LibrarySamples.slug(1), now: minutes(15))
        XCTAssertEqual(Set(onShelf(log.with([elsewhere]) { _ in nil })), [1, 2, 3], "read on on another device")
    }

    func testUndoPutsAComicBackWhereItWas() {
        var log = log
        log.remove(LibrarySamples.slug(2), now: minutes(10))
        log.putBack(LibrarySamples.slug(2))
        XCTAssertEqual(log, self.log)
        XCTAssertEqual(onShelf(log), [3, 2, 1])
    }

    func testWhatWasRemovedLongAgoIsLetGo() {
        var log = log
        log.remove(LibrarySamples.slug(1), now: now)
        log.remove(LibrarySamples.slug(2), now: now.addingTimeInterval(ReadingLog.shownFor))
        XCTAssertEqual(log.removed.count, 2, "what its series goes on with could still come back")
        log.remove(LibrarySamples.slug(3), now: now.addingTimeInterval(365 * 24 * 60 * 60))
        XCTAssertEqual(Set(log.removed.keys), Set([2, 3].map(LibrarySamples.slug)))
        for number in 100...400 { log.remove(LibrarySamples.slug(number), now: now.addingTimeInterval(Double(number) * 86_400)) }
        XCTAssertLessThanOrEqual(log.removed.count, 200)
        XCTAssertNotNil(log.removed[LibrarySamples.slug(400)])
    }

    func testALogOfTheVersionBeforeIsReadWithAllItsTimes() throws {
        let json = """
        {"places":[{"comic":"\(LibrarySamples.slug(2))","page":5,"readAt":700000100},
                   {"comic":"\(LibrarySamples.slug(1))","page":4,"readAt":700000000}],"cards":[]}
        """
        let log = try JSONDecoder().decode(ReadingLog.self, from: Data(json.utf8))
        XCTAssertEqual(log.places.map(\.page), [5, 4])
        XCTAssertEqual(log.places.map(\.readAt),
                       [700_000_100, 700_000_000].map(Date.init(timeIntervalSinceReferenceDate:)))
        XCTAssertTrue(log.removed.isEmpty)
    }
}
