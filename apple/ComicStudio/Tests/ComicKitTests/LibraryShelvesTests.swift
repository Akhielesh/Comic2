import ComicKit
import XCTest

final class LibraryShelvesTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private func home(_ catalog: LibraryCatalog, _ log: ReadingLog = ReadingLog(),
                      _ filter: LibraryFilter = .all) -> [LibraryShelf] {
        LibraryShelves.home(catalog, reading: log, featured: featured(catalog, log, filter)?.id, filter: filter, now: now)
    }
    private func featured(_ catalog: LibraryCatalog, _ log: ReadingLog = ReadingLog(),
                          _ filter: LibraryFilter = .all) -> LibraryComic? {
        LibraryShelves.featured(in: catalog, reading: log, finished: [], filter: filter, day: 0, now: now)
    }

    func testTheFeaturedOriginalIsNotRepeatedOnItsShelf() {
        let catalog = LibraryCatalog(originals: (1...3).map { LibrarySamples.comic($0, isOriginal: true) })
        XCTAssertEqual(featured(catalog)?.id, LibrarySamples.slug(1))
        let shelves = home(catalog)
        XCTAssertEqual(shelves.map(\.title), ["Studio Originals"])
        XCTAssertEqual(shelves.first?.items.map(\.id), [LibrarySamples.slug(2), LibrarySamples.slug(3)])
        XCTAssertTrue(home(LibraryCatalog()).isEmpty, "An empty shelf is never shown.")
        XCTAssertTrue(home(LibraryCatalog(originals: [LibrarySamples.comic(1)])).isEmpty)
    }

    func testNewComicsContinueInCommunityComics() {
        let few = LibraryCatalog(members: (1...10).map { LibrarySamples.comic($0) })
        XCTAssertEqual(home(few).map(\.title), ["New comics"])
        let many = home(LibraryCatalog(members: (1...14).map { LibrarySamples.comic($0) }))
        XCTAssertEqual(many.map(\.title), ["New comics", "Community comics"])
        XCTAssertEqual(many.flatMap(\.items).map(\.id), (1...14).map(LibrarySamples.slug), "No comic is shown twice.")
    }

    func testKidsFriendlyIsAShelfAndAFilter() {
        let members = (1...4).map { LibrarySamples.comic($0, rating: "G") } + [LibrarySamples.comic(5, rating: "PG-13")]
        let catalog = LibraryCatalog(members: members)
        XCTAssertEqual(home(catalog).map(\.title), ["New comics", "Kids-friendly"])
        let filtered = home(catalog, ReadingLog(), .kidsFriendly)
        XCTAssertEqual(filtered.map(\.title), ["New comics"])
        XCTAssertEqual(filtered.first?.items.count, 4)
        let none = LibraryCatalog(members: [LibrarySamples.comic(5, rating: "PG-13")])
        XCTAssertTrue(home(none, ReadingLog(), .kidsFriendly).isEmpty)
        XCTAssertNil(featured(none, ReadingLog(), .kidsFriendly))
    }

    func testSeriesAndStylesMakeShelvesWhenTheyHaveEnoughComics() {
        let members = [LibrarySamples.comic(1, style: "Ink and wash"), LibrarySamples.comic(2, style: "ink and wash"),
                       LibrarySamples.comic(3, style: "Ink and Wash"), LibrarySamples.comic(4, style: "Gouache"),
                       LibrarySamples.comic(5)]
        let issues = [LibrarySeries.Issue(comic: LibrarySamples.slug(5), number: 1),
                      LibrarySeries.Issue(comic: LibrarySamples.slug(99), number: 2),
                      LibrarySeries.Issue(comic: LibrarySamples.slug(4), number: 3)]
        let catalog = LibraryCatalog(members: members, series: [
            LibrarySeries(id: LibrarySamples.slug(50), title: "Moon Pirates", isCollection: false, issues: issues),
            LibrarySeries(id: LibrarySamples.slug(51), title: "One of One", isCollection: false,
                          issues: [issues[0], issues[1]])
        ])
        let shelves = home(catalog)
        XCTAssertEqual(shelves.map(\.title), ["New comics", "Moon Pirates", "Ink and wash"])
        XCTAssertEqual(shelves[1].items.map(\.caption), ["Issue 1", "Issue 3"], "An issue not in the Library is left out.")
        XCTAssertEqual(shelves[2].items.count, 3)
        XCTAssertEqual(LibraryShelves.styles(in: members).map(\.name), ["Ink and wash", "Gouache"])
        XCTAssertEqual(LibraryShelves.shelf(.style("INK AND WASH"), in: catalog, reading: ReadingLog(), filter: .all,
                                            now: now)?.items.count, 3)
        XCTAssertNil(LibraryShelves.shelf(.series("gone"), in: catalog, reading: ReadingLog(), filter: .all, now: now))
        XCTAssertEqual(LibraryShelves.related(to: members[3], in: catalog, filter: .all)?.items.map(\.id),
                       [5, 1, 2, 3].map(LibrarySamples.slug), "The series comes first, then the rest.")
    }

    func testTheSidebarListsTheShelvesThatHaveAPage() {
        let kids = (1...4).map { LibrarySamples.comic($0, rating: "G", style: "Gouache") }
        let others = (5...14).map { LibrarySamples.comic($0, rating: "PG-13") }
        let originals = (20...22).map { LibrarySamples.comic($0, isOriginal: true) }
        let catalog = LibraryCatalog(originals: originals, members: kids + others)
        XCTAssertEqual(home(catalog).map(\.title),
                       ["Studio Originals", "New comics", "Kids-friendly", "Gouache", "Community comics"])
        let sidebar = LibraryShelves.sidebar(catalog, reading: ReadingLog(), featured: nil, filter: .all, now: now)
        XCTAssertEqual(sidebar.map(\.title), ["Studio Originals", "Kids-friendly", "Gouache"])
        for shelf in sidebar {
            XCTAssertNotNil(LibraryShelves.shelf(shelf.kind, in: catalog, reading: ReadingLog(), filter: .all, now: now))
        }
        XCTAssertEqual(LibraryShelves.sidebar(catalog, reading: ReadingLog(), featured: nil, filter: .kidsFriendly, now: now)
            .map(\.title), ["Studio Originals"], "The Library's own filter holds here too.")
        XCTAssertTrue(LibraryShelves.sidebar(LibraryCatalog(), reading: ReadingLog(), featured: nil, filter: .all,
                                             now: now).isEmpty)
    }

    func testAStyleIsShownByItsNewestComic() throws {
        let cover = URL(string: "https://example.com/cover.webp")
        func member(_ number: Int, cover: URL?) -> LibraryComic {
            LibraryComic(id: LibrarySamples.slug(number), link: LibrarySamples.comic(number).link, title: "A Quiet Tide",
                         rating: "PG", style: "Gouache", cover: cover)
        }
        let original = LibrarySamples.comic(1, style: "Gouache", isOriginal: true)
        let catalog = LibraryCatalog(originals: [original], members: [member(2, cover: nil), member(3, cover: cover)])
        XCTAssertEqual(LibraryShelves.styles(in: catalog.comics).first?.newest?.id, LibrarySamples.slug(3))
        XCTAssertEqual(LibraryShelves.styles(in: [original, member(2, cover: nil)]).first?.newest?.id, original.id,
                       "An Original’s cover is in the app.")
    }

    func testMoreLikeThisKeepsTheLibrarysFilter() {
        let teen = (1...12).map { LibrarySamples.comic($0, rating: "PG-13", style: "Gouache") }
        let kids = [LibrarySamples.comic(20, rating: "G", style: "Gouache"), LibrarySamples.comic(21, rating: "PG")]
        let catalog = LibraryCatalog(members: teen + kids)
        XCTAssertEqual(LibraryShelves.related(to: kids[0], in: catalog, filter: .kidsFriendly)?.items.map(\.id),
                       [LibrarySamples.slug(21)], "The filter comes before the limit.")
        XCTAssertEqual(LibraryShelves.related(to: kids[0], in: catalog, filter: .all)?.items.count, 10)
        XCTAssertNil(LibraryShelves.related(to: kids[0], in: LibraryCatalog(members: teen + [kids[0]]),
                                            filter: .kidsFriendly))
    }

    func testAShelfIsCutOnlyWhenSeeAllHasTheRest() {
        let items = (1...10).map { LibraryShelf.Item(comic: LibrarySamples.comic($0)) }
        XCTAssertEqual(LibraryShelf(kind: .originals, title: "Studio Originals", items: items).rows(atMost: 6).count, 6)
        XCTAssertEqual(LibraryShelf(kind: .new, title: "New comics", items: items).rows(atMost: 6).count, 10)
        XCTAssertEqual(LibraryShelf(kind: .originals, title: "Two", items: Array(items.prefix(2))).rows(atMost: 6).count, 2)
    }

    func testContinueReadingFollowsTheReadersSavedPages() {
        let bookmarks = ReadingLog.bookmarks(in: [
            ReadingLog.bookmarkPrefix + LibrarySamples.slug(1): 4, ReadingLog.bookmarkPrefix + LibrarySamples.slug(2): 7,
            ReadingLog.bookmarkPrefix + "short": 3, ReadingLog.bookmarkPrefix + LibrarySamples.slug(3): "9",
            "ComicStudio.lastRead.elsewhere": 5
        ])
        XCTAssertEqual(bookmarks, [LibrarySamples.slug(1): 4, LibrarySamples.slug(2): 7])

        let catalog = LibraryCatalog(members: (1...5).map { LibrarySamples.comic($0, pages: $0 == 5 ? nil : 12) })
        var log = ReadingLog()
        log.note([LibrarySamples.slug(1): 4], now: now.addingTimeInterval(-50))
        log.note([LibrarySamples.slug(1): 4, LibrarySamples.slug(2): 7], now: now.addingTimeInterval(-40))
        XCTAssertEqual(log.unfinished(in: catalog, now: now).map(\.progress), ["Page 7 of 12", "Page 4 of 12"])

        // Turning a page brings a comic back to the front; the cover, page 1 and the last page are not "unfinished".
        log.note([LibrarySamples.slug(1): 5, LibrarySamples.slug(2): 7, LibrarySamples.slug(3): 1,
                  LibrarySamples.slug(4): 12, LibrarySamples.slug(5): 40], now: now.addingTimeInterval(-30))
        XCTAssertEqual(log.unfinished(in: catalog, now: now).map(\.progress), ["Page 5 of 12", "Page 40", "Page 7 of 12"])
        XCTAssertEqual(home(catalog, log).first?.kind, .continueReading)
        XCTAssertEqual(home(catalog, log).first?.items.first?.caption, "Page 5 of 12")

        log.opened(catalog.members[1], now: now)
        XCTAssertEqual(log.unfinished(in: catalog, now: now).first?.comic.id, LibrarySamples.slug(2))
        XCTAssertEqual(log.unfinished(in: LibraryCatalog(), now: now).map(\.comic.id), [LibrarySamples.slug(2)],
                       "An opened comic keeps its card when the Library no longer holds it.")
        XCTAssertTrue(log.unfinished(in: catalog, now: now.addingTimeInterval(ReadingLog.shownFor)).isEmpty)

        log.note([:], now: now)
        XCTAssertTrue(log.places.isEmpty, "A comic whose saved page is gone leaves the shelf.")
    }

    func testAWithdrawnOriginalLeavesContinueReading() {
        let original = LibrarySamples.comic(1, isOriginal: true)
        var log = ReadingLog()
        log.note([original.id: 4], now: now)
        log.opened(original, now: now)
        XCTAssertEqual(log.unfinished(in: LibraryCatalog(originals: [original]), now: now).count, 1)
        let without = LibraryCatalog(originals: [LibrarySamples.comic(2, isOriginal: true)])
        XCTAssertTrue(log.unfinished(in: without, now: now).isEmpty)
        XCTAssertTrue(log.unconfirmed(in: without, now: now).isEmpty, "The members' listing knows no Originals.")
    }

    func testAComicFromFurtherDownIsShownOnlyWhileItIsListed() {
        let comics = (1...3).map { LibrarySamples.comic($0) }
        let ids = comics.map(\.id)
        var log = ReadingLog()
        for comic in comics { log.opened(comic, now: now) }
        log.note([ids[0]: 4, ids[1]: 5, ids[2]: 6], now: now)
        let catalog = LibraryCatalog(members: [comics[0]])
        let asked = log.unconfirmed(in: catalog, now: now)
        XCTAssertEqual(Set(asked), [ids[1], ids[2]], "The loaded pages answer for the first.")

        // One is rated again; the other is withdrawn.
        let gone = log.confirm(asked, listed: [LibrarySamples.comic(2, rating: "PG-13")])
        XCTAssertEqual(gone, [ids[2]])
        XCTAssertEqual(Set(log.places.map(\.comic)), [ids[0], ids[1]])
        XCTAssertEqual(Set(log.cards.map(\.id)), [ids[0], ids[1]])
        XCTAssertEqual(log.unfinished(in: catalog, now: now).first { $0.comic.id == ids[1] }?.comic.rating, "PG-13")
        XCTAssertEqual(LibraryShelves.shelf(.continueReading, in: catalog, reading: log, filter: .kidsFriendly,
                                            now: now)?.items.map(\.id), [ids[0]])
    }
}
