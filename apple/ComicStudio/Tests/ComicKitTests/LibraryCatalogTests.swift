import ComicKit
import XCTest

/// Invented comics for the Library's tests.
enum LibrarySamples {
    static func slug(_ number: Int) -> String { String(format: "Sample%011d", number) }

    static func comic(_ number: Int, _ title: String = "A Quiet Tide", summary: String = "", creator: String? = nil,
                      rating: String = "PG", style: String? = nil, pages: Int? = 12, isLandscape: Bool = false,
                      readsRightToLeft: Bool = false, isOriginal: Bool = false, cameOut: Date? = nil) -> LibraryComic {
        LibraryComic(id: slug(number), link: DreamStreamHosts.publicComicLink(slug(number))!, title: title,
                     summary: summary, creator: creator, rating: rating, style: style, pages: pages,
                     isLandscape: isLandscape, readsRightToLeft: readsRightToLeft, isOriginal: isOriginal,
                     cameOut: cameOut)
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

    // MARK: The older issues of the series

    /// Two series: issues 1 to 4, of which only the last is among the newest comics, and a collection that shares one.
    private func serial(members: [LibraryComic]) -> LibraryCatalog {
        LibraryCatalog(originals: [LibrarySamples.comic(1, isOriginal: true)], members: members, series: [
            LibrarySeries(id: LibrarySamples.slug(500), title: "Night Market", isCollection: false,
                          issues: (1...4).map { .init(comic: LibrarySamples.slug(100 + $0), number: $0) }),
            LibrarySeries(id: LibrarySamples.slug(501), title: "Summer Nights", isCollection: true,
                          issues: [1, 102, 105].enumerated().map { .init(comic: LibrarySamples.slug($1), number: $0 + 1) })
        ], nextOffset: 48, refreshedAt: now)
    }

    func testWhatTheSeriesLackIsAskedForOnceInGroups() {
        let catalog = serial(members: [LibrarySamples.comic(104), LibrarySamples.comic(9)])
        XCTAssertEqual(catalog.missingIssues(), [101, 102, 103, 105].map(LibrarySamples.slug),
                       "Not the Original, not the newest one, and the shared one once.")
        XCTAssertEqual(catalog.missingIssues(ofFirst: 1), [101, 102, 103].map(LibrarySamples.slug))
        XCTAssertTrue(LibraryCatalog(members: comics(1...3)).missingIssues().isEmpty)

        let many = LibrarySeries(id: LibrarySamples.slug(502), title: "The Long Road", isCollection: false,
                                 issues: (1...100).map { .init(comic: LibrarySamples.slug(200 + $0), number: $0) })
        let asked = LibraryCatalog(series: [many]).missingIssues()
        let requests = LibraryCatalog.requests(for: asked)
        XCTAssertEqual(requests.map(\.count), [48, 48, 4])
        XCTAssertEqual(requests.flatMap { $0 }, asked)
        XCTAssertTrue(LibraryCatalog.requests(for: []).isEmpty)
    }

    func testAnOlderIssueIsNoNews() {
        var catalog = serial(members: [LibrarySamples.comic(104)] + comics(10...20))
        let before = catalog
        catalog.takeIssues([101, 102, 103].map { LibrarySamples.comic($0, style: "Gouache") } + [LibrarySamples.comic(300)],
                           asked: before.missingIssues())
        XCTAssertEqual(catalog.comic(LibrarySamples.slug(102))?.style, "Gouache")
        XCTAssertNil(catalog.comic(LibrarySamples.slug(300)), "Nobody asked for it.")
        XCTAssertEqual(catalog.issues.count, 3)
        XCTAssertEqual(catalog.members, before.members)
        XCTAssertEqual(catalog.comics, before.comics, "Search, the styles and the counts go by this list.")
        XCTAssertEqual(catalog.nextOffset, before.nextOffset)
        XCTAssertEqual(catalog.reach, before.reach)
        XCTAssertTrue(LibraryShelves.styles(in: catalog.comics).isEmpty)

        // The next pages hold one of them: it shows there as any other comic, once.
        catalog.appendPage([LibrarySamples.comic(103), LibrarySamples.comic(21)], nextOffset: nil)
        XCTAssertEqual(catalog.members.map(\.id).suffix(2), [103, 21].map(LibrarySamples.slug))
        XCTAssertEqual(catalog.missingIssues(), [101, 102, 105].map(LibrarySamples.slug))
    }

    func testAnIssueThatNoLongerAnswersIsDropped() {
        var catalog = serial(members: [LibrarySamples.comic(104)])
        let asked = catalog.missingIssues()
        catalog.takeIssues([101, 102, 103, 105].map { LibrarySamples.comic($0) }, asked: asked)
        XCTAssertEqual(catalog.missingIssues(), asked, "A refresh asks for them again.")
        // One of two requests was answered, without issue 2. The others stay as they are.
        catalog.takeIssues([LibrarySamples.comic(101, "Renamed")], asked: [101, 102].map(LibrarySamples.slug))
        XCTAssertEqual(Set(catalog.issues.map(\.id)), Set([101, 103, 105].map(LibrarySamples.slug)))
        XCTAssertEqual(catalog.comic(LibrarySamples.slug(101))?.title, "Renamed")
        // A series that is gone takes its issues along.
        catalog.series.removeLast()
        catalog.takeIssues([], asked: [])
        XCTAssertEqual(Set(catalog.issues.map(\.id)), Set([101, 103].map(LibrarySamples.slug)))
    }

    func testAnIssueNewerComicsPushOffThePageStaysWithItsSeries() throws {
        // A page of three; issue 4 is its last one.
        let first = [LibrarySamples.comic(8), LibrarySamples.comic(9), LibrarySamples.comic(104)]
        var catalog = serial(members: first)
        catalog.takeIssues([LibrarySamples.comic(103)], asked: catalog.missingIssues())
        let shelf = { (catalog: LibraryCatalog) in
            LibraryShelves.shelf(.series(LibrarySamples.slug(500)), in: catalog, reading: ReadingLog(), filter: .all,
                                 now: self.now)?.items.map(\.id)
        }
        let both = [103, 104].map(LibrarySamples.slug)
        XCTAssertEqual(shelf(catalog), both)

        catalog.replaceMembers([LibrarySamples.comic(7)] + first.prefix(2), nextOffset: 48)
        XCTAssertFalse(catalog.members.contains { $0.id == LibrarySamples.slug(104) })
        XCTAssertEqual(shelf(catalog), both, "The answer about the older issues may be slow, or not come.")
        XCTAssertEqual(LibraryCatalog(kept: try XCTUnwrap(catalog.keptCopy())).flatMap(shelf), both)
        XCTAssertTrue(catalog.missingIssues().contains(LibrarySamples.slug(104)), "It is asked for like the others.")

        // A comic missing from the middle of the page, or from the whole list, was withdrawn.
        catalog = serial(members: [LibrarySamples.comic(8), LibrarySamples.comic(104), LibrarySamples.comic(9)])
        catalog.replaceMembers([LibrarySamples.comic(8), LibrarySamples.comic(9)], nextOffset: 48)
        XCTAssertTrue(catalog.issues.isEmpty)
        catalog = serial(members: first)
        catalog.replaceMembers(Array(first.prefix(2)), nextOffset: nil)
        XCTAssertTrue(catalog.issues.isEmpty)
    }

    func testAnIssueThatIsNotAskedForAgainIsNotHeld() throws {
        // One series more than the Library has shelves for.
        let series = (1...LibraryShelves.seriesLimit + 1).map { number in
            LibrarySeries(id: LibrarySamples.slug(500 + number), title: "Night Market", isCollection: false,
                          issues: [.init(comic: LibrarySamples.slug(100 + number), number: 1)])
        }
        let last = LibrarySamples.comic(101 + LibraryShelves.seriesLimit)
        var catalog = LibraryCatalog(members: comics(1...60) + [last], series: series)
        XCTAssertNil(try XCTUnwrap(LibraryCatalog(kept: XCTUnwrap(catalog.keptCopy()))).comic(last.id),
                     "It could be withdrawn, and the copy would never know.")
        catalog = LibraryCatalog(members: comics(1...3), series: series)
        catalog.takeIssues([LibrarySamples.comic(101)], asked: catalog.missingIssues())
        XCTAssertEqual(catalog.issues.map(\.id), [LibrarySamples.slug(101)])
        // A newer series comes first, and the one of this issue is not among the first any more.
        catalog.series = [series.last!] + series.dropFirst().dropLast() + [series[0]]
        catalog.takeIssues([], asked: [])
        XCTAssertTrue(catalog.issues.isEmpty)
    }

    func testTheKeptCopyHasTheWholeSeries() throws {
        // Issue 4 is far down the pages that were loaded, and the copy keeps only the first of them.
        var catalog = serial(members: comics(2...60) + [LibrarySamples.comic(104)])
        catalog.takeIssues([LibrarySamples.comic(101), LibrarySamples.comic(102), LibrarySamples.comic(103, rating: "R")],
                           asked: catalog.missingIssues())
        let kept = try XCTUnwrap(LibraryCatalog(kept: XCTUnwrap(catalog.keptCopy())))
        XCTAssertEqual(kept.members, comics(2...49))
        XCTAssertEqual(kept.nextOffset, 48)
        XCTAssertEqual(kept.issues.map(\.id), [101, 102, 104].map(LibrarySamples.slug),
                       "Without the one a public surface may not show.")
        XCTAssertEqual(LibraryShelves.shelf(.series(LibrarySamples.slug(500)), in: kept, reading: ReadingLog(),
                                            filter: .all, now: now)?.items.map(\.caption), ["Issue 1", "Issue 2", "Issue 4"])
    }

    func testACopyThatWouldBeTooLargeGivesUpTheOlderIssuesFirst() throws {
        let long = String(repeating: "A quiet tide. ", count: 9_000)
        var catalog = serial(members: comics(2...20))
        catalog.takeIssues((101...103).map { LibrarySamples.comic($0, summary: long + long) },
                           asked: catalog.missingIssues())
        XCTAssertEqual(LibraryCatalog(kept: try XCTUnwrap(catalog.keptCopy()))?.issues.count, 3)
        catalog.takeIssues((101...103).map { LibrarySamples.comic($0, summary: String(repeating: long, count: 6)) },
                           asked: catalog.missingIssues())
        let kept = try XCTUnwrap(LibraryCatalog(kept: XCTUnwrap(catalog.keptCopy())))
        XCTAssertTrue(kept.issues.isEmpty)
        XCTAssertEqual(kept.members, comics(2...20), "The Library itself is never lost.")
    }

    /// The file an earlier version of the app wrote, field by field.
    func testACopyKeptBeforeThereWereOlderIssuesStillOpens() throws {
        let link = "https://comics.dreamstreamstudio.ai/c/"
        let card = { (number: Int) in
            """
            {"id":"\(LibrarySamples.slug(number))","link":"\(link)\(LibrarySamples.slug(number))","title":"A Quiet Tide",
             "summary":"","rating":"PG","pages":12,"isLandscape":false,"readsRightToLeft":false,"isOriginal":\(number == 1)}
            """
        }
        let file = """
        {"version":1,"catalog":{"originals":[\(card(1))],"members":[\(card(104))],"nextOffset":48,
         "refreshedAt":821692800,"series":[{"id":"\(LibrarySamples.slug(500))","title":"Night Market","isCollection":false,
         "issues":[{"comic":"\(LibrarySamples.slug(103))","number":3},{"comic":"\(LibrarySamples.slug(104))","number":4}]}]}}
        """
        let kept = try XCTUnwrap(LibraryCatalog(kept: Data(file.utf8)), "Everybody's Library would be empty.")
        XCTAssertEqual(kept, LibraryCatalog(
            originals: [LibrarySamples.comic(1, isOriginal: true)], members: [LibrarySamples.comic(104)],
            series: [LibrarySeries(id: LibrarySamples.slug(500), title: "Night Market", isCollection: false,
                                   issues: [.init(comic: LibrarySamples.slug(103), number: 3),
                                            .init(comic: LibrarySamples.slug(104), number: 4)])],
            nextOffset: 48, refreshedAt: Date(timeIntervalSinceReferenceDate: 821_692_800)))
        XCTAssertTrue(kept.issues.isEmpty)
        XCTAssertEqual(kept.missingIssues(), [LibrarySamples.slug(103)])
        // And a copy without older issues is still the same file, which an earlier version can read too.
        let written = try XCTUnwrap(JSONSerialization.jsonObject(with: XCTUnwrap(kept.keptCopy())) as? [String: Any])
        let catalog = try XCTUnwrap(written["catalog"] as? [String: Any])
        XCTAssertEqual(Set(catalog.keys), ["originals", "members", "series", "nextOffset", "refreshedAt"])
    }

    // MARK: The day a comic came out

    func testTheDayIsTheLaterOfThePublishingAndTheRelease() {
        let time = now.timeIntervalSince1970 * 1_000
        func day(_ published: Double?, _ released: Double? = nil) -> Date? {
            LibraryComic.dayOut(published: published, released: released, now: now)
        }
        XCTAssertEqual(day(time - 9_000, time - 5_000), now.addingTimeInterval(-5), "Published first, released later.")
        XCTAssertEqual(day(time - 5_000, time - 9_000), now.addingTimeInterval(-5))
        XCTAssertEqual(day(time - 5_000), now.addingTimeInterval(-5))
        XCTAssertEqual(day(nil, time), now)
        XCTAssertNil(day(nil), "The catalog says nothing.")
        XCTAssertNil(day(time + 1), "Still to come.")
        XCTAssertEqual(day(time - 5_000, time + 60_000), now.addingTimeInterval(-5))
        for odd in [0, -1, Double.nan, .infinity, -.infinity] { XCTAssertNil(day(odd)) }
    }

    /// A kept copy with one comic, whose day is written as `day`.
    private func kept(day: String?) -> LibraryCatalog? {
        let id = LibrarySamples.slug(4)
        let file = """
        {"version":1,"catalog":{"originals":[],"series":[],"members":[
         {"id":"\(id)","link":"https://comics.dreamstreamstudio.ai/c/\(id)","title":"A Quiet Tide","summary":"","rating":"PG",
          "pages":12,"isLandscape":false,"readsRightToLeft":false,"isOriginal":false\(day.map { #","cameOut":\#($0)"# } ?? "")}]}}
        """
        return LibraryCatalog(kept: Data(file.utf8), now: now)
    }

    func testAKeptCopyOpensWhateverItSaysOfTheDay() throws {
        let undated = LibraryCatalog(members: [LibrarySamples.comic(4)])
        XCTAssertEqual(kept(day: nil), undated, "The file of an earlier version.")
        XCTAssertEqual(kept(day: "null"), undated)
        XCTAssertEqual(kept(day: #""last week""#), undated)
        XCTAssertEqual(kept(day: "\(now.timeIntervalSinceReferenceDate + 60)"), undated, "Kept while the clock was wrong.")

        let out = now.addingTimeInterval(-60)
        XCTAssertEqual(kept(day: "\(out.timeIntervalSinceReferenceDate)")?.members.first?.cameOut, out)
        let dated = LibraryCatalog(members: [LibrarySamples.comic(4, cameOut: out)])
        XCTAssertEqual(LibraryCatalog(kept: try XCTUnwrap(dated.keptCopy()), now: now), dated)
    }

    func testAReadThatBringsNothingNewLeavesTheCatalogEqual() {
        let page = (1...4).map { LibrarySamples.comic($0, cameOut: now.addingTimeInterval(-Double($0))) }
        var catalog = serial(members: page)
        catalog.takeIssues([101, 102, 103].map { LibrarySamples.comic($0) }, asked: catalog.missingIssues())
        catalog.takePublished([LibrarySamples.comic(30)], asked: [LibrarySamples.slug(30)])
        let before = catalog
        catalog.originals = before.originals
        catalog.replaceMembers(page, nextOffset: 48)
        catalog.series = before.series
        catalog.takeIssues([101, 102, 103].map { LibrarySamples.comic($0) }, asked: catalog.missingIssues())
        XCTAssertEqual(catalog, before, "Nothing on the shelves is drawn again.")

        catalog.appendPage(comics(5...8), nextOffset: 52)
        let further = catalog
        catalog.replaceFirstPage(page, nextOffset: 48)
        XCTAssertEqual(catalog, further, "Nor when the later pages could not be read again.")
        catalog.replaceMembers(page + comics(5...8), nextOffset: 52)
        let whole = catalog
        catalog.replaceMembers(page + comics(5...8), nextOffset: 52)
        XCTAssertEqual(catalog, whole)
    }

    // MARK: What was published here

    func testAComicPublishedHereIsHeldUntilAPageHoldsIt() throws {
        var catalog = LibraryCatalog(members: comics(1...3), nextOffset: 48)
        let asked = [40, 41].map(LibrarySamples.slug)
        XCTAssertFalse(catalog.isListed(asked[0]))
        catalog.takePublished([LibrarySamples.comic(40), LibrarySamples.comic(99)], asked: asked)
        XCTAssertEqual(catalog.community.map(\.id), [40, 1, 2, 3].map(LibrarySamples.slug), "Only what was asked for and is listed.")
        XCTAssertEqual(catalog.comics, catalog.community, "Search finds it.")
        XCTAssertEqual(catalog.comic(asked[0])?.id, asked[0])
        XCTAssertFalse(catalog.isListed(asked[0]), "It is not on a page.")
        XCTAssertEqual(catalog.reach, 48, "What the pages count is what it was.")
        XCTAssertEqual(catalog.members, comics(1...3))
        XCTAssertEqual(LibraryCatalog(kept: try XCTUnwrap(catalog.keptCopy()), now: now), catalog, "Also after a restart.")

        catalog.replaceMembers(comics(1...2), nextOffset: 48)
        XCTAssertEqual(catalog.community.map(\.id), [40, 1, 2].map(LibrarySamples.slug), "A read that does not reach it.")
        catalog.replaceMembers(comics(1...3) + comics(40...40), nextOffset: 48)
        XCTAssertEqual(catalog, LibraryCatalog(members: comics(1...3) + comics(40...40), nextOffset: 48), "A page holds it.")
    }

    func testAComicPublishedHereLeavesWhenAnAnswerDoesNotListIt() {
        var catalog = serial(members: comics(2...4))
        let issue = LibrarySamples.slug(102)
        catalog.takePublished([LibrarySamples.comic(102), LibrarySamples.comic(40)], asked: [issue, LibrarySamples.slug(40)])
        XCTAssertTrue(catalog.missingIssues().contains(issue), "The issues of the series are asked for as before.")
        catalog.takeIssues([LibrarySamples.comic(102, "Renamed")], asked: [issue])
        XCTAssertEqual(catalog.community.first?.title, "Renamed")
        catalog.takeIssues([], asked: [issue])
        XCTAssertNil(catalog.comic(issue))
        XCTAssertEqual(catalog.community.map(\.id), [40, 2, 3, 4].map(LibrarySamples.slug), "Nobody asked about the other.")
        catalog.takePublished([], asked: [LibrarySamples.slug(40)])
        XCTAssertEqual(catalog, serial(members: comics(2...4)))

        catalog.takePublished((40...60).map { LibrarySamples.comic($0) }, asked: (40...60).map(LibrarySamples.slug))
        XCTAssertEqual(catalog.community.count, LibraryCatalog.publishedAtOnce + 3)
        catalog.forgetPublished(LibrarySamples.slug(40))
        XCTAssertEqual(catalog.community.first?.id, LibrarySamples.slug(41))
        catalog.forgetPublished()
        XCTAssertEqual(catalog, serial(members: comics(2...4)), "Signed out.")
    }

    func testAComicThatIsGoneLeavesEveryListAtOnce() throws {
        // Four comics to a page; the second page is loaded.
        var shop = Shop(comics: comics(1...14))
        var catalog = LibraryCatalog(originals: [LibrarySamples.comic(50, isOriginal: true)], members: shop.page(0).books,
                                     nextOffset: shop.page(0).next)
        shop.loadMore(&catalog)
        catalog.takePublished([LibrarySamples.comic(40)], asked: [LibrarySamples.slug(40)])
        catalog.withdraw([])
        XCTAssertEqual(catalog.nextOffset, 8)
        let gone = Set([2, 40].map(LibrarySamples.slug))
        catalog.withdraw(gone)
        shop.comics.remove(at: 1)
        XCTAssertTrue(gone.isDisjoint(with: catalog.comics.map(\.id)))
        XCTAssertTrue(gone.isDisjoint(with: try XCTUnwrap(LibraryCatalog(kept: XCTUnwrap(catalog.keptCopy()))).comics.map(\.id)))
        XCTAssertEqual(catalog.originals.count, 1)
        shop.loadToTheEnd(&catalog)
        XCTAssertEqual(catalog.members, shop.comics, "The next page begins where the list goes on, so none is passed over.")
    }
}
