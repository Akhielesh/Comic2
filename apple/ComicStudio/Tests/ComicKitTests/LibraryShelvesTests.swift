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

    /// The numbers of the comics on New comics and on Community comics.
    private func news(_ catalog: LibraryCatalog, _ filter: LibraryFilter = .all) -> (new: [Int], community: [Int]) {
        let shelves = home(catalog, ReadingLog(), filter)
        func numbers(_ kind: LibraryShelf.Kind) -> [Int] {
            shelves.first { $0.kind == kind }?.items.compactMap { item in
                (0...99).first { LibrarySamples.slug($0) == item.id }
            } ?? []
        }
        return (numbers(.new), numbers(.community))
    }

    /// Comics in the catalog's order, each with how many days ago it came out, if that is known.
    private func members(_ comics: [(number: Int, daysAgo: Double?)]) -> [LibraryComic] {
        comics.map { comic in
            LibrarySamples.comic(comic.number, cameOut: comic.daysAgo.map { now.addingTimeInterval(-$0 * 86_400) })
        }
    }

    func testNewComicsAreTheTenThatCameOutLast() {
        // The first one was begun last and came out first of all.
        let dated = members((1...12).map { ($0, Double(40 - $0)) })
        let shown = news(LibraryCatalog(members: dated))
        XCTAssertEqual(shown.new, Array((3...12).reversed()))
        XCTAssertEqual(shown.community, [1, 2], "The others, in the catalog's order.")
        XCTAssertEqual(Set(shown.new + shown.community), Set(1...12))
        XCTAssertEqual(shown.new.count + shown.community.count, 12, "Every comic is on one of the two.")

        let some = news(LibraryCatalog(members: members([(1, nil), (2, 5), (3, nil), (4, 1), (5, 5)] + (6...12).map { ($0, nil) })))
        XCTAssertEqual(some.new, [4, 2, 5, 1, 3, 6, 7, 8, 9, 10], "Of the same day as listed, and without a day after the rest.")
        XCTAssertEqual(some.community, [11, 12])
        let kids = news(LibraryCatalog(members: members([(1, 9), (2, 5)]) + [LibrarySamples.comic(3, rating: "PG-13", cameOut: now)]),
                        .kidsFriendly)
        XCTAssertEqual(kids.new, [2, 1], "The filter comes first.")
    }

    func testALaterPageDoesNotReorderNewComics() {
        var catalog = LibraryCatalog(members: members((1...12).map { ($0, Double($0)) }), nextOffset: 12)
        catalog.takePublished(members([(50, 2.5)]), asked: [LibrarySamples.slug(50)])
        let before = news(catalog)
        XCTAssertEqual(before.new, [1, 2, 50, 3, 4, 5, 6, 7, 8, 9], "One published here has its place by its day.")
        let page = members([(20, 0), (50, 2.5), (21, nil)])
        catalog.appendPage(page, nextOffset: 15)
        let after = news(catalog)
        XCTAssertEqual(after.new, before.new)
        XCTAssertEqual(after.community, before.community + [20, 21], "What a later page brings comes after the rest.")

        // Only a read of the list puts them in their order.
        catalog.replaceFirstPage(members((1...12).map { ($0, Double($0)) }), nextOffset: 12)
        XCTAssertEqual(news(catalog).new, before.new, "The later pages did not answer.")
        catalog.replaceMembers(members((1...12).map { ($0, Double($0)) }) + page, nextOffset: 15)
        XCTAssertEqual(news(catalog).new, [20, 1, 2, 50, 3, 4, 5, 6, 7, 8])

        var undated = LibraryCatalog(members: members([(1, nil), (2, nil)]), nextOffset: 2)
        undated.takePublished(members([(50, nil)]), asked: [LibrarySamples.slug(50)])
        XCTAssertEqual(news(undated).new, [50, 1, 2])
        undated.appendPage(members([(3, nil), (50, nil)]), nextOffset: nil)
        XCTAssertEqual(news(undated).new, [50, 1, 2], "Also when a later page holds it.")
        XCTAssertEqual(news(undated).community, [3])
    }

    func testAHiddenComicLeavesNewComicsToTheNextOne() {
        var catalog = LibraryCatalog(members: members((1...11).map { ($0, Double($0)) }), nextOffset: 11)
        catalog.takePublished(members([(50, 0)]), asked: [LibrarySamples.slug(50)])
        catalog.appendPage(members([(20, 0)]), nextOffset: nil)
        let shown = news(catalog.without([LibrarySamples.slug(1), LibrarySamples.slug(50)]))
        XCTAssertEqual(shown.new, Array(2...11))
        XCTAssertEqual(shown.community, [20])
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

    // MARK: Whole series

    /// Issues 1 to 4, the newest of them on the first page of the catalog and the others asked for by address.
    private func nightMarket(ratings: [Int: String] = [:], missing: Set<Int> = []) -> LibraryCatalog {
        let issues = (1...4).filter { !missing.contains($0) }.map {
            LibrarySamples.comic($0, "Part \($0)", rating: ratings[$0] ?? "PG")
        }
        return LibraryCatalog(members: [LibrarySamples.comic(9)] + issues.filter { $0.id == LibrarySamples.slug(4) }, series: [
            LibrarySeries(id: LibrarySamples.slug(50), title: "Night Market", isCollection: false,
                          issues: (1...4).map { .init(comic: LibrarySamples.slug($0), number: $0) })
        ], issues: issues.filter { $0.id != LibrarySamples.slug(4) }.reversed())
    }

    func testASeriesShowsItsOlderIssuesInOrder() throws {
        let shelves = home(nightMarket())
        XCTAssertEqual(shelves.map(\.title), ["New comics", "Night Market"])
        XCTAssertEqual(shelves[0].items.map(\.id), [9, 4].map(LibrarySamples.slug), "The older ones are not new.")
        XCTAssertEqual(shelves[1].items.map(\.caption), ["Issue 1", "Issue 2", "Issue 3", "Issue 4"])
        XCTAssertEqual(shelves[1].items.map(\.comic.title), ["Part 1", "Part 2", "Part 3", "Part 4"])
        XCTAssertEqual(LibraryShelves.related(to: LibrarySamples.comic(4), in: nightMarket(), filter: .all)?.items.map(\.id),
                       [1, 2, 3, 9].map(LibrarySamples.slug))

        let hidden = home(nightMarket().without([LibrarySamples.slug(2)]))
        XCTAssertEqual(hidden[1].items.map(\.caption), ["Issue 1", "Issue 3", "Issue 4"], "Hidden, or of a blocked creator.")
        let kids = home(nightMarket(ratings: [3: "PG-13"]), ReadingLog(), .kidsFriendly)
        XCTAssertEqual(try XCTUnwrap(kids.last).items.map(\.caption), ["Issue 1", "Issue 2", "Issue 4"])
    }

    func testAShortSeriesLeadsToItsPageToo() throws {
        let short = try XCTUnwrap(home(nightMarket(missing: [1, 2])).last)
        XCTAssertEqual(short.items.count, 2)
        XCTAssertTrue(short.offersSeeAll)
        XCTAssertEqual(short.series, LibrarySamples.slug(50))
        XCTAssertEqual(short.seeAllTitle, "See all issues")
        XCTAssertEqual(short.spokenSeeAll, "Night Market, series, see all issues")
        let stories = LibraryShelf(kind: .series("x"), title: "Summer Nights", items: short.items, isCollection: true)
        XCTAssertEqual(stories.seeAllTitle, "See all stories")
        XCTAssertEqual(stories.spokenSeeAll, "Summer Nights, collection, see all stories")
        let originals = LibraryShelf(kind: .originals, title: "Studio Originals", items: short.items)
        XCTAssertFalse(originals.offersSeeAll)
        XCTAssertNil(originals.series)
        XCTAssertEqual(originals.seeAllTitle, "See all")
        XCTAssertEqual(originals.spokenSeeAll, "See all Studio Originals")
    }

    func testWhenASeriesPageMayOpen() {
        func way(_ catalog: LibraryCatalog, _ filter: LibraryFilter = .all, isOffline: Bool = false,
                 listed: [SetIssue]? = nil) -> LibraryShelves.SeriesWay? {
            LibraryShelves.way(toSeries: LibrarySamples.slug(50), in: catalog, filter: filter, isOffline: isOffline,
                               listed: listed)
        }
        func page(_ ratings: [String?]) -> [SetIssue] {
            ratings.enumerated().map {
                SetIssue(slug: LibrarySamples.slug($0 + 1), number: $0 + 1, title: "Part \($0 + 1)", rating: $1)
            }
        }
        XCTAssertEqual(way(nightMarket()), .page)
        XCTAssertEqual(way(nightMarket(missing: [1, 2, 3])), .page, "The page has what the Library lacks.")
        XCTAssertEqual(way(nightMarket(), isOffline: true), .grid, "The page is not here, the issues are.")
        XCTAssertEqual(way(nightMarket(), isOffline: true, listed: page(["PG", "PG"])), .page, "It is still in memory.")
        XCTAssertEqual(way(LibraryCatalog()), .page, "A series the Library does not list has a page all the same.")
        XCTAssertNil(way(LibraryCatalog(), isOffline: true))

        XCTAssertEqual(way(nightMarket(), .kidsFriendly), .page)
        XCTAssertEqual(way(nightMarket(ratings: [3: "PG-13"]), .kidsFriendly), .grid)
        XCTAssertEqual(way(nightMarket(missing: [2]), .kidsFriendly), .grid, "Nobody knows how that one is rated.")
        XCTAssertEqual(way(nightMarket(), .kidsFriendly, listed: page(["PG", "PG", "PG", "PG", "PG-13"])), .grid,
                       "One the Library has not heard of yet.")
        XCTAssertEqual(way(nightMarket(), .kidsFriendly, listed: page(["PG", nil])), .grid)
        XCTAssertNil(way(LibraryCatalog(), .kidsFriendly), "Nothing is known of it.")
        XCTAssertEqual(way(LibraryCatalog(), .kidsFriendly, listed: page(["G", "PG"])), .page)
        XCTAssertNil(way(LibraryCatalog(), .kidsFriendly, listed: page(["G", "PG-13"])))
        let grownUp = nightMarket(ratings: [1: "PG-13", 2: "PG-13", 3: "PG-13", 4: "PG-13"])
        XCTAssertNil(way(grownUp, .kidsFriendly), "The grid would be empty.")
    }

    // MARK: What a series goes on with

    private func minutes(_ count: Double) -> Date { now.addingTimeInterval(count * 60) }

    /// Continue reading, where issues of Night Market were read to their end so many minutes ago.
    private func going(on catalog: LibraryCatalog? = nil, _ log: ReadingLog = ReadingLog(), finished: [Int: Double],
                       filter: LibraryFilter = .all, at date: Date? = nil) -> [LibraryShelf.Item] {
        let times = finished.map { (LibrarySamples.slug($0), minutes(-$1)) }
        return LibraryShelves.shelf(.continueReading, in: catalog ?? nightMarket(), reading: log,
                                    finishedAt: Dictionary(uniqueKeysWithValues: times), filter: filter,
                                    now: date ?? now)?.items ?? []
    }

    private func begun(_ pages: [Int: Int], minutesAgo: Double = 0) -> ReadingLog {
        var log = ReadingLog()
        log.note(Dictionary(uniqueKeysWithValues: pages.map { (LibrarySamples.slug($0), $1) }), now: minutes(-minutesAgo))
        return log
    }

    func testAFinishedIssueLeadsToTheNextOne() throws {
        let item = try XCTUnwrap(going(finished: [1: 5]).first)
        XCTAssertEqual(item.id, LibrarySamples.slug(2))
        XCTAssertEqual(item.caption, "Next: Issue 2")
        XCTAssertEqual(item.spokenFacts, "Next: Issue 2")
        XCTAssertTrue(item.isNext)
        XCTAssertNil(item.progress, "Nobody is in the middle of it.")
        XCTAssertEqual(going(finished: [1: 5, 2: 50, 3: 1]).map(\.caption), ["Next: Issue 4"], "One for a series.")
        XCTAssertTrue(going(finished: [4: 5]).isEmpty, "The last one that is out.")
        XCTAssertTrue(going(finished: [9: 5]).isEmpty, "A comic of no series.")
        XCTAssertTrue(going(finished: [:]).isEmpty)

        let shelves = LibraryShelves.home(nightMarket(), reading: ReadingLog(), finishedAt: [LibrarySamples.slug(1): now],
                                          featured: nil, filter: .all, now: now)
        XCTAssertEqual(shelves.first?.kind, .continueReading)
        XCTAssertEqual(shelves.first?.items.map(\.id), [LibrarySamples.slug(2)])
    }

    func testACollectionHasNoNextIssue() {
        let stories = LibraryCatalog(members: (1...4).map { LibrarySamples.comic($0) }, series: [
            LibrarySeries(id: LibrarySamples.slug(51), title: "Summer Nights", isCollection: true,
                          issues: (1...4).map { .init(comic: LibrarySamples.slug($0), number: $0) })
        ])
        XCTAssertTrue(going(on: stories, finished: [1: 5]).isEmpty)
    }

    func testTheNextIssueStandsWhereTheOneBeforeItWasFinished() {
        let others = (20...22).map { LibrarySamples.comic($0) }
        var catalog = nightMarket()
        catalog.appendPage(others, nextOffset: nil)
        var log = begun([20: 4], minutesAgo: 30)
        log.note([others[0].id: 4, others[1].id: 5], now: minutes(-20))
        log.note([others[0].id: 4, others[1].id: 5, others[2].id: 6], now: minutes(-10))
        XCTAssertEqual(going(on: catalog, log, finished: [1: 5]).map(\.id), [2, 22, 21, 20].map(LibrarySamples.slug))
        XCTAssertEqual(going(on: catalog, log, finished: [1: 15]).map(\.id), [22, 2, 21, 20].map(LibrarySamples.slug))
        XCTAssertEqual(going(on: catalog, log, finished: [1: 45]).map(\.id), [22, 21, 20, 2].map(LibrarySamples.slug))
        XCTAssertEqual(going(on: catalog, log, finished: [1: 15]).map(\.isNext), [false, true, false, false])
    }

    func testAnIssueThatCannotBeReadEndsTheSeriesThere() {
        var reading = begun([2: 4])
        reading.opened(LibrarySamples.comic(2), now: now)
        XCTAssertEqual(going(reading, finished: [1: 5]).map(\.caption), ["Page 4 of 12"], "It is a comic like any other.")
        XCTAssertEqual(going(reading, finished: [1: 5]).map(\.isNext), [false])
        XCTAssertTrue(going(begun([2: 12]), finished: [1: 5]).isEmpty, "A place on the last page, of an earlier version.")
        XCTAssertEqual(going(begun([2: 1]), finished: [1: 5]).map(\.caption), ["Next: Issue 2"], "It was only opened.")
        XCTAssertTrue(going(finished: [1: 5, 2: 50]).isEmpty, "Finished before.")
        XCTAssertTrue(going(on: nightMarket().without([LibrarySamples.slug(2)]), finished: [1: 5]).isEmpty,
                      "Hidden, or of a blocked creator.")
        XCTAssertTrue(going(on: nightMarket().without([LibrarySamples.slug(1)]), finished: [1: 5]).isEmpty,
                      "Nobody can say any more whom the one before it was for.")
        XCTAssertTrue(going(on: nightMarket(missing: [2]), finished: [1: 5]).isEmpty, "Still to come, or not known here.")
        XCTAssertTrue(going(on: nightMarket(ratings: [2: "PG-13"]), finished: [1: 5]).isEmpty, "Rated above the first.")
        XCTAssertFalse(going(on: nightMarket(ratings: [1: "PG-13", 2: "PG-13"]), finished: [1: 5]).isEmpty)
        XCTAssertTrue(going(on: nightMarket(ratings: [1: "PG-13", 2: "PG-13"]), finished: [1: 5],
                            filter: .kidsFriendly).isEmpty)
        XCTAssertFalse(going(finished: [1: 5], filter: .kidsFriendly).isEmpty)

        let gap = LibraryCatalog(members: (1...4).map { LibrarySamples.comic($0) }, series: [
            LibrarySeries(id: LibrarySamples.slug(50), title: "Night Market", isCollection: false,
                          issues: [1, 3, 4].map { .init(comic: LibrarySamples.slug($0), number: $0) })
        ])
        XCTAssertTrue(going(on: gap, finished: [1: 5]).isEmpty, "Issue 3 would tell what happened in issue 2.")
        XCTAssertEqual(going(on: gap, finished: [3: 5]).map(\.caption), ["Next: Issue 4"])
    }

    func testTheNextIssueKeepsToTheShelfsTimeAndLength() {
        let days = ReadingLog.shownFor / 60
        XCTAssertFalse(going(finished: [1: days - 1]).isEmpty)
        XCTAssertTrue(going(finished: [1: days]).isEmpty)
        let long = LibraryCatalog(members: (100...130).map { LibrarySamples.comic($0) }, series: nightMarket().series,
                                  issues: nightMarket().issues)
        let log = begun(Dictionary(uniqueKeysWithValues: (100...130).map { ($0, 4) }), minutesAgo: 10)
        let first = going(on: long, log, finished: [1: 5])
        XCTAssertEqual(first.count, ReadingLog.shownLimit)
        XCTAssertEqual(first.first?.caption, "Next: Issue 2")
        XCTAssertFalse(going(on: long, log, finished: [1: 15]).contains(where: \.isNext), "It comes after the last place.")
    }

    func testTheFeaturedComicIsNotOfferedOnTheSameScreen() {
        func home(featured: Int?) -> [LibraryShelf.Kind] {
            LibraryShelves.home(nightMarket(), reading: ReadingLog(), finishedAt: [LibrarySamples.slug(3): now],
                                featured: featured.map(LibrarySamples.slug), filter: .all, now: now).map(\.kind)
        }
        XCTAssertEqual(home(featured: 9).first, .continueReading)
        XCTAssertFalse(home(featured: 4).contains(.continueReading))
        XCTAssertEqual(LibraryShelves.sidebar(nightMarket(), reading: ReadingLog(), finishedAt: [LibrarySamples.slug(3): now],
                                              featured: nil, filter: .all, now: now).first?.kind, .continueReading,
                       "The sidebar lists the shelves the Library shows.")
    }

    func testAnOfferThatWasTakenOffStaysAwayUntilTheSeriesIsReadOn() {
        var log = begun([9: 4], minutesAgo: 60)
        let before = log.unfinished(in: nightMarket(), now: now)
        log.remove(LibrarySamples.slug(2), now: minutes(-3))
        XCTAssertEqual(going(log, finished: [1: 5]).map(\.caption), ["Page 4 of 12"])
        XCTAssertEqual(log.unfinished(in: nightMarket(), now: now), before, "What was begun is what it was.")

        XCTAssertEqual(going(log, finished: [1: 1]).first?.caption, "Next: Issue 2", "Read to its end once more.")
        XCTAssertEqual(going(log, finished: [1: 5, 2: 1]).first?.caption, "Next: Issue 3")
        XCTAssertFalse(going(log, finished: [1: 5, 2: 4]).contains(where: \.isNext),
                       "Another device finished it before the offer was taken off.")
        log.putBack(LibrarySamples.slug(2))
        XCTAssertEqual(going(log, finished: [1: 5]).first?.caption, "Next: Issue 2", "Undo.")
    }

    func testAnIssueThatWasBegunAndTakenOffDoesNotTakeTheOfferAlong() {
        var log = begun([4: 4], minutesAgo: 60)
        log.remove(LibrarySamples.slug(4), now: minutes(-3))
        XCTAssertEqual(going(log, finished: [1: 5]).map(\.caption), ["Next: Issue 2"])
    }

    func testACoverAmongOthersSaysWhichIssueItIs() throws {
        let shelves = home(nightMarket())
        XCTAssertEqual(shelves[0].items.map(\.caption), [nil, "Issue 4 · Night Market"])
        XCTAssertEqual(shelves[0].items.map(\.spokenFacts),
                       ["12 pages · Rated PG", "Issue 4 of Night Market. 12 pages · Rated PG"])
        XCTAssertEqual(shelves[1].items.first?.spokenFacts, "Issue 1", "Its own shelf says the name already.")
        let related = try XCTUnwrap(LibraryShelves.related(to: LibrarySamples.comic(9), in: nightMarket(), filter: .all))
        XCTAssertEqual(related.items.map(\.caption), ["Issue 4 · Night Market"])
        let found = LibraryShelves.items([LibrarySamples.comic(2), LibrarySamples.comic(9)], in: nightMarket())
        XCTAssertEqual(found.map(\.caption), ["Issue 2 · Night Market", nil])

        let members = (1...14).map { LibrarySamples.comic($0, style: "Gouache") }
        let issues = [3, 14].enumerated().map { LibrarySeries.Issue(comic: LibrarySamples.slug($1), number: $0 + 1) }
        let catalog = LibraryCatalog(members: members, series: [
            LibrarySeries(id: LibrarySamples.slug(50), title: "Night Market", isCollection: false, issues: issues)
        ])
        let community = home(catalog).first { $0.kind == .community }
        XCTAssertEqual(community?.items.last?.caption, "Issue 2 · Night Market")
        let style = LibraryShelves.shelf(.style("Gouache"), in: catalog, reading: ReadingLog(), filter: .all, now: now)
        XCTAssertEqual(style?.items.compactMap(\.caption), ["Issue 1 · Night Market", "Issue 2 · Night Market"])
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
        let series = LibrarySeries(id: LibrarySamples.slug(9), title: "Tides", isCollection: false,
                                   issues: [.init(comic: ids[1], number: 1), .init(comic: ids[0], number: 2)])
        let whole = LibraryCatalog(members: [comics[0]], series: [series], issues: [comics[1]])
        XCTAssertEqual(log.unconfirmed(in: whole, now: now), asked, "An older issue of a series has only its card here too.")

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
