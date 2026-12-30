import XCTest
@testable import ComicKit

/// "Kept offline", the Library's first shelf while there is no connection: when it is there, and what is on it.
final class OfflineFirstTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private let slugs = OfflineFixture.slugs

    /// Copies of three pages each. `here` says how many of them are on the device, `asked` which the person asked for;
    /// the last one was read last.
    private func shelf(here: [Int], asked: Set<Int> = []) -> OfflineShelf {
        var shelf = OfflineShelf()
        for (comic, pages) in here.enumerated() {
            let time = now.addingTimeInterval(Double(comic))
            _ = shelf.take(OfflineFixture.snapshot(comic), now: time)
            for page in 0..<pages {
                shelf.stored(OfflineFile.name(of: OfflineFixture.url("page-\(page).webp", comic: comic))!, bytes: 10,
                             of: slugs[comic])
            }
            shelf.read(slugs[comic], now: time)
            if asked.contains(comic) { shelf.ask(slugs[comic], now: time) }
        }
        return shelf
    }

    private func home(_ catalog: LibraryCatalog = LibraryCatalog(), _ log: ReadingLog = ReadingLog(),
                      _ filter: LibraryFilter = .all, offline: [OfflineCopy] = []) -> [LibraryShelf] {
        LibraryShelves.home(catalog, reading: log, featured: nil, filter: filter, offline: offline, now: now)
    }

    func testItIsAboveContinueReadingAndOnlyOffline() {
        let catalog = LibraryCatalog(originals: [LibrarySamples.comic(1, isOriginal: true)])
        let log = ReadingLog(places: [.init(comic: LibrarySamples.slug(1), page: 4, readAt: now)])
        XCTAssertEqual(home(catalog, log, offline: shelf(here: [3]).readable()).map(\.kind),
                       [.offline, .continueReading, .originals])
        XCTAssertEqual(home(catalog, log).map(\.kind), [.continueReading, .originals], "With a connection.")
        XCTAssertEqual(home(catalog, log, offline: shelf(here: [0]).readable()).map(\.kind),
                       [.continueReading, .originals], "Without a page there is nothing to open.")
        XCTAssertTrue(LibraryShelf.Kind.offline.opensReader)
        XCTAssertFalse(LibraryShelves.sidebar(catalog, reading: log, featured: nil, filter: .all, now: now)
            .contains { $0.kind == .offline })
    }

    func testTheAskedForComeFirstThenTheLatest() {
        let kept = shelf(here: [3, 3, 1, 3], asked: [1])
        XCTAssertEqual(kept.readable().map(\.slug), [slugs[1], slugs[3], slugs[2], slugs[0]])
        let items = home(offline: kept.readable()).first?.items
        XCTAssertEqual(items?.map(\.caption), [nil, nil, "1 of 3 pages here", nil])
        XCTAssertEqual(items?.first?.comic.facts, "3 pages · Rated PG")
        XCTAssertTrue(items?.allSatisfy { $0.progress == nil } == true)
    }

    func testHiddenComicsAndTheOnesTheFilterLeavesOutAreNotOnIt() {
        let kept = shelf(here: [3, 3])
        XCTAssertEqual(kept.readable(without: [slugs[1]]).map(\.slug), [slugs[0]])
        // The Library's own card says more than the copy, also what the comic is rated now.
        let catalog = LibraryCatalog(members: [
            LibraryComic(id: slugs[0], link: DreamStreamHosts.publicComicLink(slugs[0])!, title: "Paper Moon",
                         summary: "A moon folded from a letter.", rating: "PG-13")
        ])
        XCTAssertEqual(home(catalog, offline: kept.readable()).first?.items.map(\.comic.title),
                       ["Paper Moon 1", "Paper Moon"])
        XCTAssertEqual(home(catalog, ReadingLog(), .kidsFriendly, offline: kept.readable()).first?.items.map(\.id),
                       [slugs[1]])
    }

    /// "See all" lists the same comics, all of them.
    func testSeeAllListsWhatIsKept() {
        let kept = shelf(here: [3, 3, 3, 3]).readable()
        XCTAssertEqual(home(offline: kept).first?.offersSeeAll, true)
        func all(_ offline: [OfflineCopy]) -> LibraryShelf? {
            LibraryShelves.shelf(.offline, in: LibraryCatalog(), reading: ReadingLog(), filter: .all, offline: offline,
                                 now: now)
        }
        XCTAssertEqual(all(kept)?.items.count, 4)
        XCTAssertNil(all([]))
    }

    // MARK: When

    func testWhatChangesWhileTheLibraryIsOnScreenWaits() {
        var choice = OfflineShelfChoice()
        choice.comesOnScreen(isOffline: false)
        choice.learns(isOffline: true)
        XCTAssertFalse(choice.isShown, "The connection went while the person looked at the shelves.")
        choice.comesOnScreen(isOffline: true)
        XCTAssertTrue(choice.isShown)
        choice.learns(isOffline: false)
        XCTAssertTrue(choice.isShown, "It is back, and nothing goes from under a finger.")
        choice.comesOnScreen(isOffline: false)
        XCTAssertFalse(choice.isShown)
    }

    func testTheFirstAnswerCountsUntilTheLibraryIsTouched() {
        var choice = OfflineShelfChoice()
        choice.comesOnScreen(isOffline: nil)
        XCTAssertFalse(choice.isShown)
        choice.learns(isOffline: nil)
        choice.learns(isOffline: true)
        XCTAssertTrue(choice.isShown)

        choice = OfflineShelfChoice()
        choice.comesOnScreen(isOffline: nil)
        choice.learns(isOffline: false)
        choice.learns(isOffline: true)
        XCTAssertFalse(choice.isShown, "Only the first answer; this one is a change.")

        choice = OfflineShelfChoice()
        choice.comesOnScreen(isOffline: nil)
        choice.isTouched()
        choice.learns(isOffline: true)
        XCTAssertFalse(choice.isShown)
        choice.comesOnScreen(isOffline: true)
        XCTAssertTrue(choice.isShown, "The next time, it is there.")
    }
}
