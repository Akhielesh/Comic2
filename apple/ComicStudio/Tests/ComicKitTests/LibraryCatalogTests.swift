import ComicKit
import XCTest

/// Invented comics for the Library's tests.
enum LibrarySamples {
    static func slug(_ number: Int) -> String { String(format: "Sample%011d", number) }

    static func comic(_ number: Int, _ title: String = "A Quiet Tide", summary: String = "", creator: String? = nil,
                      rating: String = "PG", style: String? = nil, pages: Int? = 12, isLandscape: Bool = false,
                      readsRightToLeft: Bool = false, isOriginal: Bool = false) -> LibraryComic {
        LibraryComic(id: slug(number), link: DreamStreamHosts.publicComicLink(slug(number))!, title: title,
                     summary: summary, creator: creator, rating: rating, style: style, pages: pages,
                     isLandscape: isLandscape, readsRightToLeft: readsRightToLeft, isOriginal: isOriginal)
    }
}

final class LibraryCatalogTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private func comics(_ numbers: ClosedRange<Int>) -> [LibraryComic] { numbers.map { LibrarySamples.comic($0) } }

    func testFactsAndRatings() {
        XCTAssertEqual(LibrarySamples.comic(1, pages: 15).facts, "15 pages · Rated PG")
        XCTAssertEqual(LibrarySamples.comic(1, pages: 1).facts, "1 page · Rated PG")
        XCTAssertEqual(LibrarySamples.comic(1, pages: nil).facts, "Rated PG")
        XCTAssertTrue(LibrarySamples.comic(1, rating: "G").isKidsFriendly)
        XCTAssertFalse(LibrarySamples.comic(1, rating: "PG-13").isKidsFriendly)
        XCTAssertFalse(LibrarySamples.comic(1, rating: "R").isListable)
        XCTAssertNil(DreamStreamHosts.publicComicLink("../../elsewhere"))
    }

    func testTheFirstLaunchShowsTheOriginalsThatAreOut() {
        let bundled = StudioOriginals.firstLaunch
        XCTAssertEqual(bundled.count, 9)
        XCTAssertTrue(bundled.allSatisfy { $0.isListable && $0.isOriginal && !$0.summary.isEmpty && $0.style != nil })
        XCTAssertTrue(StudioOriginals.held.isDisjoint(with: bundled.map(\.id)))
        XCTAssertEqual(StudioOriginals.edition("DSOriginalMarg001")?.readsRightToLeft, true)
    }

    func testTheOriginalsKeepTheAppsOrderSoTheOpeningComicStays() throws {
        let bundled = StudioOriginals.firstLaunch
        // As the server lists them: the fox first, then the glass hills.
        let fox = try XCTUnwrap(bundled.first { $0.id == "DSOriginalFox0001" })
        let answer = [fox] + bundled.filter { $0.id != fox.id }.reversed()
        XCTAssertNotEqual(answer.map(\.id), bundled.map(\.id))
        XCTAssertEqual(StudioOriginals.inOrder(answer), bundled)
        let read = LibraryCatalog(originals: StudioOriginals.inOrder(answer))
        XCTAssertEqual(LibraryShelves.featured(in: read, reading: ReadingLog(), finished: [], filter: .all, day: 0, now: now),
                       bundled.first)

        let new = LibrarySamples.comic(1, isOriginal: true)
        XCTAssertEqual(StudioOriginals.inOrder([new, fox, bundled[0]]), [bundled[0], fox, new],
                       "One this version does not know comes last.")

        // A copy kept by an earlier version is in the server's order.
        let kept = try XCTUnwrap(LibraryCatalog(kept: XCTUnwrap(LibraryCatalog(originals: answer).keptCopy())))
        XCTAssertEqual(kept.originals, bundled)
    }

    func testTheCatalogGoesStaleAfterTenMinutes() {
        XCTAssertTrue(LibraryCatalog().isStale(now: now))
        let catalog = LibraryCatalog(refreshedAt: now)
        XCTAssertFalse(catalog.isStale(now: now.addingTimeInterval(599)))
        XCTAssertTrue(catalog.isStale(now: now.addingTimeInterval(600)))
        XCTAssertTrue(catalog.isStale(now: now.addingTimeInterval(-5)), "A clock set back never keeps a copy fresh.")
    }

    func testTheConnectionComingBackMakesAFailedReadGood() {
        let catalog = LibraryCatalog(refreshedAt: now)
        let soon = now.addingTimeInterval(60)
        func catchUp(hasTrouble: Bool, hasLaterPageTrouble: Bool, at time: Date) -> LibraryCatalog.CatchUp {
            catalog.catchUp(hasTrouble: hasTrouble, hasLaterPageTrouble: hasLaterPageTrouble, now: time)
        }
        XCTAssertEqual(catchUp(hasTrouble: false, hasLaterPageTrouble: false, at: soon), .nothing,
                       "A short gap reads nothing again.")
        XCTAssertEqual(catchUp(hasTrouble: true, hasLaterPageTrouble: false, at: soon), .everything)
        XCTAssertEqual(catchUp(hasTrouble: false, hasLaterPageTrouble: true, at: soon), .laterPage,
                       "Load more comics failed: only that page is asked for again.")
        XCTAssertEqual(catchUp(hasTrouble: true, hasLaterPageTrouble: true, at: soon), .everything)
        let late = now.addingTimeInterval(600)
        XCTAssertEqual(catchUp(hasTrouble: false, hasLaterPageTrouble: false, at: late), .everything)
        XCTAssertEqual(catchUp(hasTrouble: false, hasLaterPageTrouble: true, at: late), .everything)
    }

    func testBeingOfflineIsToldApartFromASilentCatalog() {
        for code in [URLError.Code.notConnectedToInternet, .dataNotAllowed, .internationalRoamingOff] {
            XCTAssertEqual(LibraryTrouble(URLError(code)), .offline)
        }
        XCTAssertEqual(LibraryTrouble(URLError(.networkConnectionLost)), .unavailable)
        XCTAssertEqual(LibraryTrouble(APIFailure(status: 503)), .unavailable)
        XCTAssertEqual(LibraryTrouble(LibraryTrouble.offline), .offline)
        XCTAssertEqual(RequestOutcome.classify(LibraryTrouble.offline), .definite(status: nil, code: nil),
                       "Known to be offline, a read is not asked again.")
    }

    func testAFreshFirstPageKeepsTheLaterPagesItOverlaps() {
        var catalog = LibraryCatalog(members: comics(1...6), nextOffset: 6)
        catalog.replaceFirstPage([LibrarySamples.comic(0)] + comics(1...2), nextOffset: 3)
        XCTAssertEqual(catalog.members.map(\.id), (0...6).map(LibrarySamples.slug))
        XCTAssertEqual(catalog.nextOffset, 6, "A comic added in front may already be counted; a row may be read twice.")

        catalog.replaceFirstPage(comics(20...22), nextOffset: 3)
        XCTAssertEqual(catalog.members.map(\.id), (20...22).map(LibrarySamples.slug), "No overlap: the page stands alone.")
        XCTAssertEqual(catalog.nextOffset, 3)
        catalog.appendPage(comics(22...24), nextOffset: nil)
        XCTAssertEqual(catalog.members.map(\.id), (20...24).map(LibrarySamples.slug))
        catalog.replaceMembers(comics(20...21) + comics(21...21), nextOffset: 2)
        XCTAssertEqual(catalog.members.map(\.id), (20...21).map(LibrarySamples.slug))
        XCTAssertEqual(catalog.nextOffset, 2)
    }

    /// The members' list as the server pages it, newest first, four comics to a page.
    private struct Shop {
        var comics: [LibraryComic]

        func page(_ offset: Int) -> (books: [LibraryComic], next: Int?) {
            let books = Array(comics.dropFirst(offset).prefix(4))
            return (books, books.count == 4 ? offset + 4 : nil)
        }

        func loadMore(_ catalog: inout LibraryCatalog) {
            guard let offset = catalog.nextOffset else { return }
            let page = page(offset)
            catalog.appendPage(page.books, nextOffset: page.next)
        }

        func loadToTheEnd(_ catalog: inout LibraryCatalog) {
            while catalog.nextOffset != nil { loadMore(&catalog) }
        }

        /// The first page and the later ones as far as they were loaded, as the Library reads them again.
        func refresh(_ catalog: inout LibraryCatalog) {
            var (books, next) = page(0)
            while let offset = next, offset < catalog.reach {
                let later = page(offset)
                books += later.books
                next = later.next
            }
            catalog.replaceMembers(books, nextOffset: next)
        }
    }

    func testNoComicIsPassedOverAfterTheListMoves() {
        // Two comics are published between the first page and the second.
        var shop = Shop(comics: comics(1...14))
        var catalog = LibraryCatalog(members: shop.page(0).books, nextOffset: shop.page(0).next)
        shop.comics = comics(21...22) + shop.comics
        shop.loadMore(&catalog)
        catalog.replaceFirstPage(shop.page(0).books, nextOffset: shop.page(0).next)
        shop.loadToTheEnd(&catalog)
        XCTAssertEqual(catalog.members, shop.comics)

        // A comic on the first page is withdrawn once the second is loaded.
        shop = Shop(comics: comics(1...14))
        catalog = LibraryCatalog(members: shop.page(0).books, nextOffset: shop.page(0).next)
        shop.loadMore(&catalog)
        shop.comics.remove(at: 1)
        catalog.replaceFirstPage(shop.page(0).books, nextOffset: shop.page(0).next)
        shop.loadToTheEnd(&catalog)
        XCTAssertEqual(catalog.members, shop.comics)
    }

    func testARefreshReadsAsFarAsWasLoadedSoAWithdrawnComicLeavesALaterPage() {
        var shop = Shop(comics: comics(1...14))
        var catalog = LibraryCatalog(members: shop.page(0).books, nextOffset: shop.page(0).next)
        shop.loadMore(&catalog)
        XCTAssertEqual(catalog.reach, 8)
        shop.comics.remove(at: 6)
        shop.refresh(&catalog)
        XCTAssertEqual(catalog.members, Array(shop.comics.prefix(8)), "The later page stays, without the comic.")
        XCTAssertEqual(catalog.nextOffset, 8)

        shop.loadToTheEnd(&catalog)
        XCTAssertNil(catalog.nextOffset)
        XCTAssertEqual(catalog.reach, 13, "At the end of the list, it reaches every comic.")
        shop.comics.remove(at: 12)
        shop.refresh(&catalog)
        XCTAssertEqual(catalog.members, shop.comics)
    }

    func testTheKeptCopyComesBackAndIsCheckedAgain() throws {
        XCTAssertNil(LibraryCatalog(refreshedAt: now).keptCopy(), "An empty catalog never replaces a kept copy.")
        let refused = LibrarySamples.comic(3, rating: "R")
        let series = LibrarySeries(id: LibrarySamples.slug(9), title: "Tides", isCollection: false,
                                   issues: [.init(comic: LibrarySamples.slug(1), number: 1)])
        let catalog = LibraryCatalog(originals: [LibrarySamples.comic(1, isOriginal: true)],
                                     members: [refused] + comics(4...80), series: [series], nextOffset: 96,
                                     refreshedAt: now)
        let kept = try XCTUnwrap(LibraryCatalog(kept: XCTUnwrap(catalog.keptCopy())))
        XCTAssertEqual(kept.originals, catalog.originals)
        XCTAssertEqual(kept.members, comics(4...50), "The first page, without the comic a public surface may not show.")
        XCTAssertEqual(kept.nextOffset, 48)
        XCTAssertEqual(kept.series, [series])
        XCTAssertEqual(kept.refreshedAt, now)
        XCTAssertNil(LibraryCatalog(kept: Data()))
        XCTAssertNil(LibraryCatalog(kept: Data(#"{"version":2,"catalog":{}}"#.utf8)))
    }
}
