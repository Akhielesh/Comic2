import XCTest
@testable import ComicKit

/// The copies as files: what is there after reading, asking, stopping, signing out and starting again.
final class OfflineStoreTests: XCTestCase {
    private final class Clock: @unchecked Sendable {
        private let lock = NSLock()
        private var seconds: TimeInterval = 1_000
        var now: Date {
            lock.lock()
            defer { lock.unlock() }
            return Date(timeIntervalSince1970: seconds)
        }
        func pass(_ more: TimeInterval) {
            lock.lock()
            seconds += more
            lock.unlock()
        }
    }

    private let person = OfflineOwner.account("11111111-2222-4333-8444-555555555555")
    private let other = OfflineOwner.account("99999999-2222-4333-8444-555555555555")
    private let clock = Clock()
    private var root = URL(fileURLWithPath: "/")

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("offline-" + UUID().uuidString)
    }

    override func tearDown() {
        try? FileManager.default.removeItem(at: root)
    }

    private func store(limit: Int = 10_000, owner: OfflineOwner? = .reader) async -> OfflineStore {
        let clock = clock
        let store = OfflineStore(root: root, limit: limit, now: { clock.now })
        if let owner { await store.open(owner) }
        return store
    }

    private func paths() -> [String] {
        ((try? FileManager.default.subpathsOfDirectory(atPath: root.path)) ?? []).sorted()
    }

    private func page(_ page: Int, comic: Int = 0) -> URL { OfflineFixture.url("page-\(page).webp", comic: comic) }

    /// A finished download in a file of its own.
    private func download(_ data: Data) throws -> URL {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try data.write(to: file)
        return file
    }

    func testAComicKeepsItselfOnceAPageIsShown() async {
        let store = await store()
        let snapshot = OfflineFixture.snapshot()
        await store.offer(snapshot, for: .reader)
        // Looking at a comic's page in the Library is not reading it.
        XCTAssertEqual(paths(), [])
        await store.keep(OfflineFixture.picture(50), at: page(0), for: .reader)
        let kept = await store.publication(of: snapshot.slug, for: .reader)
        XCTAssertEqual(kept, snapshot.data)
        let art = await store.data(at: page(0), isReading: true, for: .reader)
        XCTAssertEqual(art, OfflineFixture.picture(50))
        let missing = await store.data(at: page(1), isReading: true, for: .reader)
        XCTAssertNil(missing)
        let lacking = await store.missing(from: snapshot.files, for: .reader)
        XCTAssertEqual(lacking, [page(1), page(2)])
        // Only a comic that is kept is worth fetching ahead.
        let ahead = await [store.ahead(page(0), for: .reader), store.ahead(page(1), for: .reader),
                           store.ahead(page(0, comic: 1), for: .reader), store.ahead(page(1), for: person)]
        XCTAssertEqual(ahead, [.here, .missing, .unknown, .unknown])
        XCTAssertEqual(paths(), ["reader", "reader/\(snapshot.slug)",
                                 "reader/\(snapshot.slug)/K1234567890abcdefghijk_page-0.webp",
                                 "reader/\(snapshot.slug)/publication.json", "reader/index.json"])
    }

    func testAPageThatIsNoPictureIsNotKept() async {
        let store = await store()
        await store.offer(OfflineFixture.snapshot(), for: .reader)
        await store.keep(Data("<html>".utf8), at: page(0), for: .reader)
        await store.keep(OfflineFixture.picture(50), at: page(0, comic: 1), for: .reader)
        XCTAssertEqual(paths(), [])
    }

    func testCopiesAreThereAfterAnotherLaunch() async {
        let snapshot = OfflineFixture.snapshot()
        let first = await store()
        await first.offer(snapshot, for: .reader)
        await first.keep(OfflineFixture.picture(50), at: page(0), for: .reader)
        let second = await store()
        let shelf = await second.shelf(for: .reader)
        XCTAssertEqual(shelf?.automatic.map(\.keptPageCount), [1])
        let art = await second.data(at: page(0), isReading: true, for: .reader)
        XCTAssertNotNil(art)
    }

    func testTheOldestComicMakesRoom() async {
        let store = await store(limit: 700)
        for comic in 0..<3 {
            await store.offer(OfflineFixture.snapshot(comic), for: .reader)
            await store.keep(OfflineFixture.picture(200), at: page(0, comic: comic), for: .reader)
            clock.pass(10)
        }
        let slugs = OfflineFixture.slugs
        var shelf = await store.shelf(for: .reader)
        XCTAssertEqual(shelf?.automatic.map(\.slug), [slugs[2], slugs[1]])
        XCTAssertFalse(paths().contains("reader/" + slugs[0]))
        // The comic being read stops at the limit and stays as far as it got.
        await store.keep(OfflineFixture.picture(500), at: page(1, comic: 2), for: .reader)
        shelf = await store.shelf(for: .reader)
        XCTAssertEqual(shelf?.copies.count, 2)
        XCTAssertEqual(shelf?[slugs[2]]?.keptPageCount, 1)
        await store.setLimit(400)
        shelf = await store.shelf(for: .reader)
        XCTAssertEqual(shelf?.copies.keys.sorted(), [slugs[2]])
    }

    // MARK: Fetched ahead of the reader

    /// A comic of three pages whose first one was read.
    private func open(_ comic: Int = 0, in store: OfflineStore, bytes: Int = 100) async {
        await store.offer(OfflineFixture.snapshot(comic), for: .reader)
        await store.keep(OfflineFixture.picture(bytes), at: page(0, comic: comic), for: .reader)
        clock.pass(10)
    }

    private func fetchAhead(_ number: Int, comic: Int = 0, in store: OfflineStore, bytes: Int = 100) async -> OfflineStore.Arrival {
        await store.keepAhead(OfflineFixture.picture(bytes), at: page(number, comic: comic), for: .reader)
    }

    func testPagesFetchedAheadAreHereWithoutBeingKeptOffline() async {
        let store = await store()
        let slug = OfflineFixture.slugs[0]
        let early = await fetchAhead(1, in: store)
        XCTAssertEqual(early, .dropped, "Nothing is kept of a comic nobody has read a page of.")
        await open(in: store)
        for number in 1...2 {
            let arrival = await fetchAhead(number, in: store)
            XCTAssertEqual(arrival, .kept)
        }
        let broken = await store.keepAhead(Data("<html>".utf8), at: page(2), for: .reader)
        XCTAssertEqual(broken, .unusable)
        let stranger = await store.keepAhead(OfflineFixture.picture(100), at: page(1), for: person)
        XCTAssertEqual(stranger, .dropped)
        let shelf = await store.shelf(for: .reader)
        XCTAssertEqual(shelf?[slug]?.isWhole, true)
        XCTAssertEqual(shelf?.state(of: slug, download: nil), .notKept)
        XCTAssertEqual(shelf?.asked, [])
        XCTAssertEqual(shelf?.readable().map(\.keptPageCount), [3])
        XCTAssertEqual(shelf?.automaticBytes, 400)
        XCTAssertEqual(shelf?[slug]?.openedAt, Date(timeIntervalSince1970: 1_000), "Fetching is not reading.")
        let art = await store.data(at: page(2), isReading: false, for: .reader)
        XCTAssertEqual(art?.count, 100)
    }

    func testPagesFetchedAheadGoFirstWhenRoomIsNeeded() async {
        let store = await store(limit: 1_000)
        let slugs = OfflineFixture.slugs
        for comic in 0..<2 {
            await open(comic, in: store)
            for number in 1...2 { _ = await fetchAhead(number, comic: comic, in: store) }
        }
        // 800 bytes. Another comic needs 300: the last page of the oldest one goes, which nobody has looked at.
        await open(2, in: store, bytes: 200)
        var shelf = await store.shelf(for: .reader)
        XCTAssertEqual(slugs.prefix(3).map { shelf?[$0]?.keptPageCount }, [2, 3, 1])
        XCTAssertFalse(paths().contains("reader/\(slugs[0])/K1234567890abcdefghijk_page-2.webp"))
        XCTAssertEqual(shelf?.automaticBytes, 1_000)
        // A page that was looked at stays as long as any other comic does.
        _ = await store.data(at: page(1), isReading: true, for: .reader)
        _ = await fetchAhead(1, comic: 2, in: store, bytes: 200)
        shelf = await store.shelf(for: .reader)
        XCTAssertEqual(slugs.prefix(3).map { shelf?[$0]?.keptPageCount }, [2, 1, 2])
        // Without any left it is the comic read longest ago, and that is the second one now.
        _ = await fetchAhead(2, comic: 2, in: store, bytes: 200)
        shelf = await store.shelf(for: .reader)
        XCTAssertEqual(slugs.prefix(3).map { shelf?[$0]?.keptPageCount }, [2, nil, 3])
    }

    func testGoingAheadStopsAtTheLimit() async {
        let store = await store(limit: 500)
        await open(in: store)
        _ = await fetchAhead(2, in: store, bytes: 200)
        let standing = await store.ahead(page(1), for: .reader)
        XCTAssertEqual(standing, .missing)
        let tooMuch = await fetchAhead(1, in: store, bytes: 200)
        XCTAssertEqual(tooMuch, .noRoom)
        _ = await fetchAhead(1, in: store, bytes: 100)
        let full = await store.ahead(OfflineFixture.url("page-3.webp"), for: .reader)
        XCTAssertEqual(full, .unknown, "It has no such page.")
        var shelf = await store.shelf(for: .reader)
        XCTAssertEqual(shelf?.automaticBytes, 500)
        // The page somebody reads comes in all the same, in the place of one nobody has looked at.
        await store.setLimit(400)
        shelf = await store.shelf(for: .reader)
        XCTAssertEqual(shelf?[OfflineFixture.slugs[0]]?.missing, ["K1234567890abcdefghijk_page-2.webp"])
        let none = await store.ahead(page(2), for: .reader)
        XCTAssertEqual(none, .missing)
        await store.keep(OfflineFixture.picture(200), at: page(2), for: .reader)
        shelf = await store.shelf(for: .reader)
        XCTAssertEqual(shelf?[OfflineFixture.slugs[0]]?.missing, ["K1234567890abcdefghijk_page-1.webp"])
        let isFull = await store.ahead(page(1), for: .reader)
        XCTAssertEqual(isFull, .full)
    }

    func testAskingToKeepAComicKeepsWhatWasFetchedAhead() async {
        let store = await store()
        await open(in: store)
        for number in 1...2 { _ = await fetchAhead(number, in: store) }
        let missing = await store.ask(OfflineFixture.snapshot(), for: .reader)
        XCTAssertEqual(missing, [])
        let went = await store.dropAhead(for: .reader)
        XCTAssertFalse(went)
        await store.setLimit(0)
        let shelf = await store.shelf(for: .reader)
        XCTAssertEqual(shelf?.state(of: OfflineFixture.slugs[0], download: nil), .kept)
    }

    func testAFullDeviceGetsItsRoomBack() async {
        let store = await store()
        await open(in: store)
        _ = await fetchAhead(1, in: store)
        let went = await store.dropAhead(for: .reader)
        XCTAssertTrue(went)
        // Another download found no room at the same moment. The one that finds none later has to stop.
        clock.pass(1)
        let isShared = await store.dropAhead(for: .reader)
        XCTAssertTrue(isShared)
        clock.pass(1)
        let isStillFull = await store.dropAhead(for: .reader)
        XCTAssertFalse(isStillFull)
        let shelf = await store.shelf(for: .reader)
        XCTAssertEqual(shelf?[OfflineFixture.slugs[0]]?.keptPageCount, 1)
        XCTAssertFalse(paths().contains { $0.hasSuffix("page-1.webp") })
        // It is written down, so another launch agrees.
        let second = await self.store()
        let again = await second.shelf(for: .reader)
        XCTAssertEqual(again?.copies, shelf?.copies)
    }

    // MARK: Several with one yes

    func testABatchIsWrittenDownUntilSomebodyHearsItsEnd() async throws {
        let first = await store()
        let slugs = OfflineFixture.slugs
        await open(0, in: first)
        let batch = OfflineBatch(id: slugs[3], isCollection: false, comics: Array(slugs[..<3]), refused: 1)
        let asked = await first.ask((0..<3).map { OfflineFixture.snapshot($0) }, as: batch, for: .reader)
        XCTAssertEqual(asked.map(\.slug), Array(slugs[..<3]), "Every one at once, in the order of the series.")
        XCTAssertEqual(asked.map(\.missing.count), [2, 3, 3])
        for (slug, missing) in asked.prefix(2) {
            for url in missing {
                let arrival = await first.bring(try download(OfflineFixture.picture(100)), at: url, of: slug, for: .reader)
                XCTAssertEqual(arrival, .kept)
            }
        }
        // The app was closed meanwhile.
        let second = await store()
        let shelf = await second.shelf(for: .reader)
        XCTAssertEqual(shelf?.batches[slugs[3]], batch)
        let stranger = await second.end(slugs[3], for: person)
        XCTAssertNil(stranger)
        let result = await second.end(slugs[3], for: .reader)
        XCTAssertEqual(result, OfflineBatch.Result(isCollection: false, kept: 2, total: 4))
        let twice = await second.end(slugs[3], for: .reader)
        XCTAssertNil(twice)
    }

    func testWhatThePersonTakesBackIsNotMissingAtTheEnd() async {
        let store = await store()
        let slugs = OfflineFixture.slugs
        let batch = OfflineBatch(id: slugs[3], isCollection: true, comics: [slugs[0], slugs[1]], refused: 0)
        _ = await store.ask([OfflineFixture.snapshot(0, pages: 0), OfflineFixture.snapshot(1)], as: batch, for: .reader)
        await store.leaveBatches(slugs[1], for: .reader)
        await store.stopAsking(slugs[1], for: .reader)
        let result = await store.end(slugs[3], for: .reader)
        XCTAssertEqual(result, OfflineBatch.Result(isCollection: true, kept: 1, total: 1))
        _ = await store.ask([OfflineFixture.snapshot(1)], as: batch, for: .reader)
        for slug in batch.comics { await store.leaveBatches(slug, for: .reader) }
        let shelf = await store.shelf(for: .reader)
        XCTAssertEqual(shelf?.batches, [:])
        // Nothing could be written down, so nothing is on its way.
        let nowhere = OfflineStore(root: nil)
        await nowhere.open(.reader)
        let asked = await nowhere.ask([OfflineFixture.snapshot(0)], as: batch, for: .reader)
        XCTAssertTrue(asked.isEmpty)
        let none = await nowhere.shelf(for: .reader)
        XCTAssertEqual(none?.batches, [:])
    }

    func testALowerLimitCountsForCopiesThatWereNotOpen() async {
        let store = await store()
        for comic in 0..<2 {
            await store.offer(OfflineFixture.snapshot(comic), for: .reader)
            await store.keep(OfflineFixture.picture(200), at: page(0, comic: comic), for: .reader)
            clock.pass(10)
        }
        await store.open(person)
        await store.setLimit(400)
        await store.open(.reader)
        let shelf = await store.shelf(for: .reader)
        XCTAssertEqual(shelf?.copies.keys.sorted(), [OfflineFixture.slugs[1]])
        XCTAssertFalse(paths().contains("reader/" + OfflineFixture.slugs[0]))
    }

    func testACopySaysWhenTheComicShowsOtherPages() async {
        let store = await store()
        let snapshot = OfflineFixture.snapshot()
        let first = await store.offer(snapshot, for: .reader)
        await store.keep(OfflineFixture.picture(50), at: page(2), for: .reader)
        let same = await store.offer(snapshot, for: .reader)
        let reworded = await store.offer(OfflineFixture.snapshot(bytes: 120), for: .reader)
        let shorter = await store.offer(OfflineFixture.snapshot(pages: 2, bytes: 120), for: .reader)
        XCTAssertEqual([first, same, reworded, shorter], [false, false, false, true])
        XCTAssertFalse(paths().contains { $0.hasSuffix("page-2.webp") })
    }

    func testACheckOnlyTakesAwayWhatIsGone() async throws {
        let store = await store()
        let kept = OfflineFixture.snapshot()
        await store.offer(kept, for: .reader)
        for number in 0..<3 { await store.keep(OfflineFixture.picture(50), at: page(number), for: .reader) }
        func snapshot(_ pages: [String], _ data: String) throws -> OfflineSnapshot {
            try XCTUnwrap(OfflineSnapshot(slug: kept.slug, title: kept.title, rating: "PG", data: Data(data.utf8),
                                          pictures: pages.map { OfflineFixture.url($0) }, recordings: []))
        }
        // Page 2 was drawn again. The new one is not here, so the copy stays whole until the comic is opened.
        let edited = try snapshot(["page-0.webp", "page-1.webp", "page-2b.webp"], "{}")
        let afterEdit = await store.check(edited, for: .reader)
        var copy = await store.shelf(for: .reader)?[kept.slug]
        XCTAssertFalse(afterEdit)
        XCTAssertEqual([copy?.keptPageCount, copy?.pageCount], [3, 3])
        let words = await store.publication(of: kept.slug, for: .reader)
        XCTAssertEqual(words, kept.data)
        // A page the author took out goes, and what is left is whole.
        let afterCut = await store.check(try snapshot(["page-0.webp", "page-1.webp"], "{ }"), for: .reader)
        copy = await store.shelf(for: .reader)?[kept.slug]
        XCTAssertTrue(afterCut)
        XCTAssertEqual([copy?.keptPageCount, copy?.pageCount], [2, 2])
        // A withheld page goes even when another page is new.
        let held = try snapshot(["page-0.webp", "page-3.webp"], #"{"render":{"withheld":"safety"}}"#)
        let afterHold = await store.check(held, for: .reader)
        XCTAssertTrue(afterHold)
        XCTAssertFalse(paths().contains { $0.hasSuffix("page-1.webp") })
        // Nothing is written down for a comic that is not here.
        let elsewhere = await store.check(OfflineFixture.snapshot(1), for: .reader)
        XCTAssertFalse(elsewhere)
    }

    /// The app draws balloons now that a copy from before says need a connection. Nothing else about it has changed.
    func testACopyLearnsThatItsLetteringNeedsNoConnectionAnyMore() async throws {
        let store = await store()
        await store.offer(OfflineFixture.snapshot(lettersOnline: true), for: .reader)
        await store.keep(OfflineFixture.picture(50), at: page(0), for: .reader)
        let before = await store.shelf(for: .reader)?[OfflineFixture.slugs[0]]
        XCTAssertEqual(before?.lettersOnline, true)
        let showsOtherFiles = await store.check(OfflineFixture.snapshot(), for: .reader)
        XCTAssertFalse(showsOtherFiles)
        let after = await store.shelf(for: .reader)?[OfflineFixture.slugs[0]]
        XCTAssertEqual(after?.lettersOnline, false)
        XCTAssertEqual(after?.files, before?.files)
    }

    /// An index from an earlier version learns which pictures make a page, though no picture and no word has changed.
    func testACopyLearnsWhatItsPagesAreMadeOf() async throws {
        let store = await store()
        let old = OfflineFixture.snapshot()
        await store.offer(old, for: .reader)
        await store.keep(OfflineFixture.picture(50), at: page(0), for: .reader)
        let new = try XCTUnwrap(OfflineSnapshot(slug: old.slug, title: old.title, rating: "PG", data: old.data,
                                                pictures: old.files, pages: [[page(0)], [page(1), page(2)]], recordings: []))
        let showsOtherFiles = await store.offer(new, for: .reader)
        XCTAssertFalse(showsOtherFiles)
        let copy = await store.shelf(for: .reader)?[old.slug]
        XCTAssertEqual([copy?.pageCount, copy?.keptPageCount], [2, 1])
    }

    /// What was made from an older answer is not written over a newer one.
    func testACheckOfAnOlderAnswerChangesNothing() async throws {
        let store = await store()
        let old = OfflineFixture.snapshot(lettersOnline: true)
        await store.offer(old, for: .reader)
        await store.keep(OfflineFixture.picture(50), at: page(0), for: .reader)
        let new = OfflineFixture.snapshot(bytes: 120, lettersOnline: true)
        await store.offer(new, for: .reader)
        let late = await store.check(OfflineFixture.snapshot(), madeFrom: old.data, for: .reader)
        XCTAssertFalse(late)
        let kept = await store.publication(of: old.slug, for: .reader)
        XCTAssertEqual(kept, new.data)
        XCTAssertNotEqual(old.data, new.data)
        await store.check(OfflineFixture.snapshot(bytes: 120), madeFrom: new.data, for: .reader)
        let after = await store.shelf(for: .reader)?[old.slug]
        XCTAssertEqual(after?.lettersOnline, false)
    }

    func testReadingAgainIsWrittenDownOnceAMinute() async {
        let store = await store()
        await store.offer(OfflineFixture.snapshot(), for: .reader)
        await store.keep(OfflineFixture.picture(50), at: page(0), for: .reader)
        let opened = await store.shelf(for: .reader)?[OfflineFixture.slugs[0]]?.openedAt
        clock.pass(30)
        _ = await store.data(at: page(0), isReading: true, for: .reader)
        clock.pass(40)
        // The Library drawing its cover is not reading.
        _ = await store.data(at: page(0), isReading: false, for: .reader)
        var now = await store.shelf(for: .reader)?[OfflineFixture.slugs[0]]?.openedAt
        XCTAssertEqual(now, opened)
        _ = await store.data(at: page(0), isReading: true, for: .reader)
        now = await store.shelf(for: .reader)?[OfflineFixture.slugs[0]]?.openedAt
        XCTAssertEqual(now, opened?.addingTimeInterval(70))
    }

    func testKeepOfflineBringsWhatIsMissing() async throws {
        let store = await store(limit: 300)
        let snapshot = OfflineFixture.snapshot(pages: 2, recordings: 1)
        await store.offer(snapshot, for: .reader)
        await store.keep(OfflineFixture.picture(50), at: page(0), for: .reader)
        let missing = await store.ask(snapshot, for: .reader)
        XCTAssertEqual(missing, Array(snapshot.files.dropFirst()))

        let recording = OfflineFixture.url("audio-0.wav")
        // Asked for, it may be larger than the room for comics that keep themselves.
        let source = try download(OfflineFixture.picture(900))
        var arrival = await store.bring(source, at: page(1), of: snapshot.slug, for: .reader)
        XCTAssertEqual(arrival, .kept)
        XCTAssertFalse(FileManager.default.fileExists(atPath: source.path))
        arrival = await store.bring(try download(Data("<html>".utf8)), at: recording, of: snapshot.slug, for: .reader)
        XCTAssertEqual(arrival, .unusable)
        arrival = await store.bring(try download(OfflineFixture.recording(60)), at: recording, of: snapshot.slug,
                                    for: .reader)
        XCTAssertEqual(arrival, .kept)
        let shelf = await store.shelf(for: .reader)
        XCTAssertEqual(shelf?.state(of: snapshot.slug, download: nil), .kept)
        XCTAssertEqual(shelf?[snapshot.slug]?.bytes, 100 + 50 + 900 + 60)
    }

    func testStoppedDownloadsLeaveOnlyWhatWasRead() async throws {
        let store = await store()
        let unread = OfflineFixture.snapshot(0)
        let read = OfflineFixture.snapshot(1)
        await store.offer(read, for: .reader)
        await store.keep(OfflineFixture.picture(50), at: page(0, comic: 1), for: .reader)
        for snapshot in [unread, read] { _ = await store.ask(snapshot, for: .reader) }
        _ = await store.bring(try download(OfflineFixture.picture(50)), at: page(0), of: unread.slug, for: .reader)
        for snapshot in [unread, read] { await store.stopAsking(snapshot.slug, for: .reader) }
        let shelf = await store.shelf(for: .reader)
        XCTAssertEqual(shelf?.copies.keys.sorted(), [read.slug])
        XCTAssertFalse(paths().contains("reader/" + unread.slug))
        // What was still on its way is not taken in any more.
        let late = await store.bring(try download(OfflineFixture.picture(50)), at: page(1), of: unread.slug, for: .reader)
        XCTAssertEqual(late, .dropped)
    }

    func testAWithheldPageLeavesTheDevice() async {
        let store = await store()
        await store.offer(OfflineFixture.snapshot(pages: 2), for: .reader)
        for number in 0..<2 { await store.keep(OfflineFixture.picture(50), at: page(number), for: .reader) }
        await store.offer(OfflineFixture.snapshot(pages: 1, bytes: 90), for: .reader)
        let art = await store.data(at: page(1), isReading: true, for: .reader)
        XCTAssertNil(art)
        XCTAssertFalse(paths().contains { $0.hasSuffix("page-1.webp") })
        let data = await store.publication(of: OfflineFixture.slugs[0], for: .reader)
        XCTAssertEqual(data?.count, 90)
    }

    func testSigningOutDeletesTheAccountsCopiesOnly() async {
        let store = await store()
        await store.offer(OfflineFixture.snapshot(0), for: .reader)
        await store.keep(OfflineFixture.picture(50), at: page(0), for: .reader)
        await store.open(person)
        let empty = await store.shelf(for: person)
        XCTAssertEqual(empty?.copies.count, 0)
        await store.offer(OfflineFixture.snapshot(1), for: person)
        await store.keep(OfflineFixture.picture(50), at: page(0, comic: 1), for: person)
        // A signed-in person never sees what was read signed out.
        let readers = await store.publication(of: OfflineFixture.slugs[0], for: person)
        XCTAssertNil(readers)

        await store.open(.reader)
        XCTAssertFalse(paths().contains { $0.hasPrefix("account-") })
        let kept = await store.publication(of: OfflineFixture.slugs[0], for: .reader)
        XCTAssertNotNil(kept)
        // A page that was still loading does not bring the account's folder back.
        await store.keep(OfflineFixture.picture(50), at: page(1, comic: 1), for: person)
        await store.offer(OfflineFixture.snapshot(1), for: person)
        let asked = await store.ask(OfflineFixture.snapshot(1), for: person)
        XCTAssertNil(asked)
        XCTAssertFalse(paths().contains { $0.hasPrefix("account-") })
    }

    func testAnAccountThatEndedWhileTheAppWasClosedIsDeletedAtTheNextLaunch() async {
        let first = await store(owner: person)
        await first.offer(OfflineFixture.snapshot(0), for: person)
        await first.keep(OfflineFixture.picture(50), at: page(0), for: person)
        XCTAssertTrue(paths().contains { $0.hasPrefix("account-") })
        _ = await store(owner: other)
        XCTAssertFalse(paths().contains { $0.hasPrefix("account-1111") })
    }

    func testAnInterruptedWriteLeavesNothingBehind() async throws {
        let first = await store()
        for comic in 0..<2 {
            await first.offer(OfflineFixture.snapshot(comic), for: .reader)
            await first.keep(OfflineFixture.picture(50), at: page(0, comic: comic), for: .reader)
        }
        let slugs = OfflineFixture.slugs
        let folder = root.appendingPathComponent("reader")
        // A file the index does not know, a comic it does not know, and one whose publication is gone.
        try OfflineFixture.picture(50).write(to: folder.appendingPathComponent(slugs[0] + "/K1234567890abcdefghijk_page-1.webp"))
        try FileManager.default.createDirectory(at: folder.appendingPathComponent(slugs[3]), withIntermediateDirectories: true)
        try FileManager.default.removeItem(at: folder.appendingPathComponent(slugs[1] + "/publication.json"))
        let second = await store()
        let shelf = await second.shelf(for: .reader)
        XCTAssertEqual(shelf?.copies.keys.sorted(), [slugs[0]])
        XCTAssertEqual(paths(), ["reader", "reader/\(slugs[0])", "reader/\(slugs[0])/K1234567890abcdefghijk_page-0.webp",
                                 "reader/\(slugs[0])/publication.json", "reader/index.json"])
    }

    func testABrokenFileIsDownloadedAgain() async throws {
        let store = await store()
        let snapshot = OfflineFixture.snapshot(pages: 1)
        await store.offer(snapshot, for: .reader)
        await store.keep(OfflineFixture.picture(50), at: page(0), for: .reader)
        let file = root.appendingPathComponent("reader/\(snapshot.slug)/K1234567890abcdefghijk_page-0.webp")
        try Data([1, 2, 3]).write(to: file)
        let art = await store.data(at: page(0), isReading: true, for: .reader)
        XCTAssertNil(art)
        let missing = await store.missing(of: snapshot.slug, for: .reader)
        XCTAssertEqual(missing, [page(0)])
        await store.keep(OfflineFixture.picture(60), at: page(0), for: .reader)
        let again = await store.data(at: page(0), isReading: true, for: .reader)
        XCTAssertEqual(again?.count, 60)
    }

    func testRemoveAndRemoveAll() async {
        let store = await store()
        for comic in 0..<2 {
            await store.offer(OfflineFixture.snapshot(comic), for: .reader)
            await store.keep(OfflineFixture.picture(50), at: page(0, comic: comic), for: .reader)
        }
        let removed = await [store.remove(OfflineFixture.slugs[0], for: .reader),
                             store.remove(OfflineFixture.slugs[0], for: .reader)]
        XCTAssertEqual(removed, [true, false])
        var shelf = await store.shelf(for: .reader)
        XCTAssertEqual(shelf?.copies.count, 1)
        await store.removeAll(for: .reader)
        shelf = await store.shelf(for: .reader)
        XCTAssertEqual(shelf?.copies.count, 0)
        XCTAssertEqual(paths(), ["reader", "reader/index.json"])
    }

    func testTheScreensHearOfEveryChangeAndWhoseItIs() async {
        final class Heard: @unchecked Sendable {
            private let lock = NSLock()
            private var changes: [(OfflineOwner, Int)] = []
            func add(_ owner: OfflineOwner, _ shelf: OfflineShelf) {
                lock.lock()
                changes.append((owner, shelf.copies.count))
                lock.unlock()
            }
            var all: [(OfflineOwner, Int)] {
                lock.lock()
                defer { lock.unlock() }
                return changes
            }
        }
        let heard = Heard()
        let store = OfflineStore(root: root, changed: { heard.add($0, $1) })
        await store.open(person)
        await store.offer(OfflineFixture.snapshot(), for: person)
        await store.keep(OfflineFixture.picture(50), at: page(0), for: person)
        await store.open(.reader)
        XCTAssertEqual(heard.all.map(\.0), [person, person, .reader])
        XCTAssertEqual(heard.all.map(\.1), [0, 1, 0])
    }

    func testWithoutAFolderNothingIsKept() async {
        let store = OfflineStore(root: nil)
        await store.open(.reader)
        await store.offer(OfflineFixture.snapshot(), for: .reader)
        await store.keep(OfflineFixture.picture(50), at: page(0), for: .reader)
        let asked = await store.ask(OfflineFixture.snapshot(), for: .reader)
        XCTAssertNil(asked)
        let shelf = await store.shelf(for: .reader)
        XCTAssertEqual(shelf?.copies.count, 0)
    }
}
