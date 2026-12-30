import ComicKit
import XCTest

final class LibrarySearchTests: XCTestCase {
    private func titles(_ query: String, _ comics: [LibraryComic]) -> [String] {
        LibrarySearch.results(for: query, in: comics).map(\.title)
    }

    func testCaseAccentsAndWidthNeverMatter() {
        let comics = [LibrarySamples.comic(1, "Café Lumière"), LibrarySamples.comic(2, "The Long Night")]
        for query in ["cafe", "CAFÉ", "lumiere cafe", "ｃａｆｅ", "  café   lumière "] {
            XCTAssertEqual(titles(query, comics), ["Café Lumière"], query)
        }
        XCTAssertEqual(titles("", comics), [])
        XCTAssertEqual(titles("!?", comics), [])
        XCTAssertEqual(titles("cafe night", comics), [], "Every word must match.")
    }

    func testTheTitleCountsMostThenCreatorStyleAndSynopsis() {
        let comics = [
            LibrarySamples.comic(1, "Low Water", summary: "A harbor at dawn."),
            LibrarySamples.comic(2, "Six Bells", style: "Harbor risograph"),
            LibrarySamples.comic(3, "The Kite", creator: "Harbor House"),
            LibrarySamples.comic(4, "Under the Old Harbor Wall"),
            LibrarySamples.comic(5, "Harbor Lights"),
            LibrarySamples.comic(6, "Harbor")
        ]
        XCTAssertEqual(titles("harbor", comics), ["Harbor", "Harbor Lights", "Under the Old Harbor Wall", "The Kite",
                                                   "Six Bells", "Low Water"])
        XCTAssertEqual(titles("harb", comics).first, "Harbor Lights", "Typing finds a title from its first letters.")
        XCTAssertEqual(titles("old wall", comics), ["Under the Old Harbor Wall"])
    }

    func testOneLetterAndPartsOfSynopsisWordsDoNotMatchEverything() {
        let comics = [LibrarySamples.comic(1, "Heartland", summary: "A smart cart."), LibrarySamples.comic(2, "Art Class")]
        XCTAssertEqual(titles("a", comics), ["Art Class"])
        XCTAssertEqual(titles("art", comics), ["Art Class", "Heartland"])
        XCTAssertEqual(titles("mart", comics), [])
    }

    func testFormatWordsFindABook() {
        let comics = [LibrarySamples.comic(1, "One", readsRightToLeft: true), LibrarySamples.comic(2, "Two", isLandscape: true),
                      LibrarySamples.comic(3, "Three", isOriginal: true)]
        XCTAssertEqual(titles("right to left", comics), ["One"])
        XCTAssertEqual(titles("landscape", comics), ["Two"])
        XCTAssertEqual(titles("studio original", comics), ["Three"])
    }

    func testMyComicsAreFoundByTheirTitles() {
        func mine(_ id: String, _ name: String) -> MyComic {
            MyComic(id: id, name: name, updatedAt: Date(timeIntervalSince1970: 1_800_000_000))
        }
        let comics = [mine("a", "The Night Market"), mine("b", "Night"), mine("c", "Café Midnight"), mine("d", "  "),
                      mine("e", "Night Train")]
        func found(_ query: String) -> [String] { LibrarySearch.titles(for: query, in: comics).map(\.id) }
        XCTAssertEqual(found("night"), ["b", "e", "a", "c"], "The title itself, then its start, a word and part of one.")
        XCTAssertEqual(found("NIGHT market"), ["a"], "Every word must be in the title.")
        XCTAssertEqual(found("cafe"), ["c"])
        XCTAssertEqual(found("untitled"), ["d"], "A comic without a name is found under the title its card shows.")
        XCTAssertEqual(found(" "), [])
        XCTAssertEqual(found("zebra"), [])
        let twins = LibrarySearch.titles(for: "night", in: [mine("y", "Night"), mine("x", "Night")])
        XCTAssertEqual(twins.map(\.id), ["y", "x"], "Equal matches keep the list's order.")
    }

    func testAKeptListWithoutAMatchIsNoAnswerWhileANewerOneIsOnItsWay() {
        let kept = [MyComic(id: "a", name: "Night", updatedAt: Date(timeIntervalSince1970: 1_800_000_000))]
        func found(_ query: String, isReading: Bool) -> [String]? {
            LibrarySearch.titles(for: query, in: kept, isReading: isReading)?.map(\.id)
        }
        XCTAssertNil(found("market", isReading: true))
        XCTAssertEqual(found("market", isReading: false), [])
        XCTAssertEqual(found("night", isReading: true), ["a"], "What the kept list has shows at once.")
        XCTAssertEqual(found("night", isReading: false), ["a"])
    }

    func testAFoundComicStaysOnlyWhileTheCatalogStillNamesIt() {
        let rain = LibrarySamples.comic(1, "Lantern Riders")
        let snow = LibrarySamples.comic(2, "The Paper Lantern")
        let tide = LibrarySamples.comic(3, "A Quiet Tide")
        func found(_ kept: [LibraryComic], _ answer: [LibraryComic], _ title: String = "lantern", isWhole: Bool = true,
                   beyond loaded: [LibraryComic] = []) -> [LibraryComic] {
            LibrarySearch.found(kept, after: answer, for: title, isWhole: isWhole, beyond: loaded)
        }
        XCTAssertEqual(found([tide], [rain, snow]), [tide, rain, snow])
        XCTAssertEqual(found([tide], [rain, snow], beyond: [snow]), [tide, rain], "A loaded comic is not found twice.")
        XCTAssertEqual(found([tide, rain, snow], [snow]), [tide, snow], "A whole answer without it: no longer listed.")
        XCTAssertEqual(found([rain, snow], [snow], isWhole: false), [rain, snow], "It may be past the first answers.")
        let rated = LibrarySamples.comic(1, "Lantern Riders", rating: "PG-13")
        XCTAssertEqual(found([rain], [rated]), [rated], "A comic is taken as it is now.")
        XCTAssertEqual(found([rain], [], "Lan*tern"), [], "The catalog is asked without the star.")
        XCTAssertEqual(found([rain], [], "**"), [rain])
    }

    private func answer(_ words: String, _ known: [LibraryComic], _ filter: LibraryFilter = .kidsFriendly,
                        titleLimit: Int = 48) -> LibraryAnswer {
        LibraryAnswer(words: words, in: known, filter: filter, titleLimit: titleLimit)
    }

    func testTheFilterHoldsForTheLibrarysComicsAndForTheCatalogsAnswer() {
        let loaded = [LibrarySamples.comic(1, "Harbor Lights"), LibrarySamples.comic(2, "Harbor", rating: "PG-13")]
        let named = [LibrarySamples.comic(3, "The Old Harbor", rating: "G"),
                     LibrarySamples.comic(4, "Harbor After Dark", rating: "PG-13")]
        let known = loaded + LibrarySearch.found([], after: named, for: "harbor", isWhole: true, beyond: loaded)

        let filtered = answer("harbor", known)
        XCTAssertEqual(filtered.comics.map(\.title), ["Harbor Lights", "The Old Harbor"])
        XCTAssertNil(filtered.nothing)
        XCTAssertEqual(filtered.count, "2 comics")
        XCTAssertEqual(filtered.spoken, "2 kids-friendly comics", "The spoken count is of the comics on screen.")
        XCTAssertEqual(answer("lights", known).spoken, "1 kids-friendly comic")

        let all = answer("harbor", known, .all)
        XCTAssertEqual(all.comics.map(\.title), ["Harbor", "Harbor Lights", "Harbor After Dark", "The Old Harbor"],
                       "Without the filter the same words find the rest too, and the best match leads.")
        XCTAssertEqual(all.spoken, "4 comics")
        XCTAssertEqual(all.spoken, all.count)
    }

    func testNothingToShowSaysWhy() {
        let known = [LibrarySamples.comic(1, "Harbor", rating: "PG-13"), LibrarySamples.comic(2, "Low Tide"),
                     LibrarySamples.comic(3, "Six Bells", summary: "A harbor at dawn.", rating: "PG-13")]
        let left = answer("harbor", known)
        XCTAssertEqual(left.nothing, .filteredOut(2))
        XCTAssertEqual(left.title, "No kids-friendly comics match “harbor”.")
        XCTAssertEqual(left.advice, "2 other comics do.")
        XCTAssertEqual(left.spoken, left.title, "What is spoken is what is on screen.")
        XCTAssertEqual(answer("bells", known).advice, "1 other comic does.")

        for filter in LibraryFilter.allCases {
            let nothing = answer("zebra", known, filter)
            XCTAssertEqual(nothing.nothing, .noMatch, "Without the filter there would be nothing either.")
            XCTAssertEqual(nothing.title, "No comics match “zebra”.")
            XCTAssertEqual(nothing.advice, "Try a title, a style, or a word from the story.")
            XCTAssertEqual(nothing.spoken, nothing.title)
        }
    }

    func testAFullAnswerWithNothingToShowIsNotTheLastWord() {
        func night(_ numbers: ClosedRange<Int>, rating: String = "PG-13") -> [LibraryComic] {
            numbers.map { LibrarySamples.comic($0, "Night \($0)", rating: rating) }
        }
        let full = answer("night", night(1...3), titleLimit: 3)
        XCTAssertEqual(full.nothing, .filteredOutSoFar, "The catalog may have more titles than it named.")
        XCTAssertEqual(full.title, "No kids-friendly comics among the first matches for “night”.")
        XCTAssertEqual(full.advice, "Type more of the title to look further.")
        XCTAssertEqual(answer("night", night(1...2), titleLimit: 3).nothing, .filteredOut(2))
        let told = [LibrarySamples.comic(9, "Low Tide", summary: "One night.", rating: "PG-13")]
        XCTAssertEqual(answer("night", night(1...2) + told, titleLimit: 3).nothing, .filteredOut(3),
                       "Only titles count: the catalog looks at nothing else.")
        XCTAssertNil(answer("night", night(1...3) + night(4...4, rating: "PG"), titleLimit: 3).nothing)
        XCTAssertEqual(answer("night", night(1...3), .all, titleLimit: 3).count, "3 comics")
    }

    // MARK: Series by their names

    /// Two issues of each series; the last of them is rated for teenagers.
    private let shelves = LibraryCatalog(
        members: (1...12).map { LibrarySamples.comic($0, "Part \($0)", rating: $0 > 10 ? "PG-13" : "PG") },
        series: [("Moon Pirates", 1), ("The Night Market", 3), ("Lumière Café", 5), ("Moonlit Roads", 7),
                 ("The Moon Garden", 9), ("Moon After Dark", 11)].map { title, first in
            LibrarySeries(id: LibrarySamples.slug(50 + first), title: title, isCollection: title == "The Moon Garden",
                          issues: [.init(comic: LibrarySamples.slug(first), number: 1),
                                   .init(comic: LibrarySamples.slug(first + 1), number: 2),
                                   // Older than what the Library has, or still to come.
                                   .init(comic: LibrarySamples.slug(first + 100), number: 3)])
        }
    )

    private func found(_ query: String, _ filter: LibraryFilter = .all,
                       way: LibraryShelves.SeriesWay? = .page) -> [SeriesFind] {
        LibrarySearch.series(for: query, in: shelves, filter: filter) { _ in way }
    }

    func testASeriesIsFoundByPartOfItsName() {
        XCTAssertEqual(found("pirates").map(\.title), ["Moon Pirates"])
        XCTAssertEqual(found("PIRA").map(\.title), ["Moon Pirates"])
        for query in ["cafe", "LUMIERE", "ｃａｆｅ lumière"] {
            XCTAssertEqual(found(query).map(\.title), ["Lumière Café"], query)
        }
        XCTAssertTrue(found("pirates market").isEmpty, "Every word stands in one name.")
        XCTAssertTrue(found("part").isEmpty, "An issue’s own title is not the name of its series.")
        XCTAssertTrue(found("").isEmpty)
        XCTAssertEqual(found("moon").map(\.title), ["Moon Pirates", "Moon After Dark", "Moonlit Roads"],
                       "Three at most, the best first.")
    }

    func testASeriesSaysWhatItIsAndHowMuchOfItThereIs() throws {
        let series = try XCTUnwrap(found("pirates").first)
        XCTAssertEqual(series.facts, "Series · 3 issues", "Its own page has them all.")
        XCTAssertEqual(series.spoken, "Moon Pirates, series, 3 issues")
        XCTAssertEqual(series.cover.id, LibrarySamples.slug(1))
        XCTAssertEqual(found("pirates", way: .grid).first?.facts, "Series · 2 issues", "The grid has those that are here.")
        let collection = try XCTUnwrap(found("garden", way: .grid).first)
        XCTAssertEqual(collection.facts, "Collection · 2 comics")
        XCTAssertEqual(collection.spoken, "The Moon Garden, collection, 2 comics")
    }

    func testOnlyASeriesThatLeadsSomewhereAndSuitsIsListed() {
        XCTAssertTrue(found("moon", way: nil).isEmpty)
        XCTAssertEqual(found("moon", .kidsFriendly, way: .grid).map(\.title), ["Moon Pirates", "Moonlit Roads", "The Moon Garden"],
                       "One with nothing for the filter gives its place to the next.")
        let hidden = shelves.without([LibrarySamples.slug(1), LibrarySamples.slug(2)])
        XCTAssertTrue(LibrarySearch.series(for: "pirates", in: hidden, filter: .all) { _ in .page }.isEmpty)
        let ways = LibrarySearch.series(for: "after dark", in: shelves, filter: .kidsFriendly) {
            LibraryShelves.way(toSeries: $0.id, in: shelves, filter: .kidsFriendly, isOffline: true, listed: nil)
        }
        XCTAssertTrue(ways.isEmpty)
    }

    func testASeriesStandsAloneWhereNoComicMatches() {
        func answer(_ words: String, _ filter: LibraryFilter = .all) -> LibraryAnswer {
            LibraryAnswer(words: words, in: shelves.comics, series: found(words, filter), filter: filter, titleLimit: 48)
        }
        let alone = answer("moon pirates")
        XCTAssertTrue(alone.comics.isEmpty)
        XCTAssertNil(alone.nothing, "Something was found.")
        XCTAssertEqual(alone.spoken, "1 series")
        XCTAssertEqual(answer("moon").spoken, "3 series")
        XCTAssertEqual(answer("garden").spoken, "1 collection")
        XCTAssertEqual(answer("moon", .kidsFriendly).spoken, "2 series, 1 collection")
        XCTAssertEqual(answer("zebra").spoken, "No comics match “zebra”.")

        let known = shelves.comics + [LibrarySamples.comic(20, "Moon Tide"), LibrarySamples.comic(21, "A Moon, Twice")]
        let both = LibraryAnswer(words: "moon", in: known, series: found("pirates"), filter: .all, titleLimit: 48)
        XCTAssertEqual(both.count, "2 comics", "Only comics are counted over the comics.")
        XCTAssertEqual(both.spoken, "1 series, 2 comics")
        let kids = LibraryAnswer(words: "moon", in: known, series: found("pirates"), filter: .kidsFriendly, titleLimit: 48)
        XCTAssertEqual(kids.spoken, "1 series, 2 kids-friendly comics")
    }

    func testBeforeTypingOnlyWhatTheFilterShowsIsOffered() {
        let catalog = LibraryCatalog(
            originals: [LibrarySamples.comic(1, "One", rating: "PG-13", style: "Gouache", isOriginal: true),
                        LibrarySamples.comic(2, "Two", style: "Ink", isOriginal: true)],
            members: [LibrarySamples.comic(3, "Three", rating: "PG-13", style: "Night ink"),
                      LibrarySamples.comic(4, "Four", rating: "PG-13", style: "gouache"),
                      LibrarySamples.comic(5, "Five", style: "Gouache"),
                      LibrarySamples.comic(6, "Six", rating: "G", style: "Gouache"),
                      LibrarySamples.comic(7, "Seven", rating: "PG-13", style: "Ink")]
        )
        let all = SearchStart(catalog, filter: .all)
        XCTAssertEqual(all.originals?.items.map(\.comic.title), ["One", "Two"])
        XCTAssertEqual(all.styles.map(\.name), ["Gouache", "Ink", "Night ink"])
        XCTAssertEqual(all.styles.map(\.comics.count), [4, 2, 1])

        let filtered = SearchStart(catalog, filter: .kidsFriendly)
        XCTAssertEqual(filtered.originals?.items.map(\.comic.title), ["Two"])
        XCTAssertEqual(filtered.styles.map(\.name), ["Gouache", "Ink"], "A style with none left is not shown.")
        XCTAssertEqual(filtered.styles.map(\.comics.count), [2, 1], "They are counted from what the filter shows.")
        for style in filtered.styles {
            let list = LibraryShelves.shelf(.style(style.name), in: catalog, reading: ReadingLog(),
                                            filter: .kidsFriendly, now: Date(timeIntervalSince1970: 1_800_000_000))
            XCTAssertEqual(list?.items.map(\.comic), style.comics, "The list behind a style has what its row counts.")
        }

        let teen = LibraryCatalog(originals: [catalog.originals[0]], members: [catalog.members[0]])
        XCTAssertTrue(SearchStart(teen, filter: .kidsFriendly).isEmpty)
        XCTAssertNil(SearchStart(teen, filter: .kidsFriendly).originals)
        XCTAssertFalse(SearchStart(teen, filter: .all).isEmpty)
        XCTAssertTrue(SearchStart(LibraryCatalog(), filter: .all).isEmpty)
    }

    private func mine(_ id: String, _ name: String, edited hour: Int = 0, needsYou: Bool = false,
                      isWorking: Bool = false) -> MyComic {
        MyComic(id: id, name: name, updatedAt: Date(timeIntervalSince1970: 1_800_000_000 + Double(hour) * 3_600),
                needsYou: needsYou, isWorking: isWorking)
    }

    private func own(_ words: String, _ comics: [MyComic]?, isReading: Bool = false) -> OwnComicsAnswer {
        OwnComicsAnswer(words: words, in: comics, isReading: isReading)
    }

    func testBeforeTypingMyComicsAreTheLatestAndWhatNeedsThePersonFirst() {
        let comics = [mine("a", "Night Market", edited: 1), mine("b", "Harbor", edited: 5),
                      mine("c", "Six Bells", edited: 0, needsYou: true), mine("d", "Low Tide", edited: 3, isWorking: true),
                      mine("e", "The Kite", edited: 2, needsYou: true)]
        let latest = own("", comics)
        XCTAssertEqual(latest.comics.map(\.id), ["e", "c", "b", "d", "a"])
        XCTAssertNil(latest.spoken(for: ""), "Nothing is spoken before anything is typed.")

        let narrowed = own("night", comics)
        XCTAssertEqual(narrowed, .matches([comics[0]]))
        XCTAssertEqual(narrowed.spoken(for: "night"), "1 comic")
        XCTAssertEqual(own("zebra", comics), .noMatch)
        XCTAssertEqual(own("zebra", comics).spoken(for: "zebra"), "No comics match “zebra”.")
        XCTAssertEqual(own("", comics), latest, "Clearing the field brings them back.")

        let many = (1...20).map { mine("m\($0)", "Comic \($0)", edited: $0) }
        XCTAssertEqual(own("", many).comics.map(\.id), ["m20", "m19", "m18", "m17", "m16", "m15"])
        XCTAssertEqual(own("", many).comics.count, OwnComicsAnswer.latestLimit)
        XCTAssertEqual(own("comic", many).comics.count, 20, "What is typed for is not cut short.")
        let twins = [mine("y", "Night"), mine("x", "Night")]
        XCTAssertEqual(own("", twins).comics.map(\.id), ["x", "y"], "Equal dates keep one order.")
    }

    func testMyComicsKnowsNoneYetFromNotKnown() {
        for words in ["", "night"] {
            XCTAssertEqual(own(words, nil), .unknown)
            XCTAssertEqual(own(words, nil, isReading: true), .unknown)
            XCTAssertNil(own(words, nil).spoken(for: words))
            XCTAssertEqual(own(words, []), .noComics, "There is nothing to match before the first comic.")
            XCTAssertTrue(own(words, []).comics.isEmpty)
        }
        XCTAssertEqual(own("", [], isReading: true), .noComics, "Nothing blinks while the list is read again.")
        XCTAssertEqual(own("night", [], isReading: true), .unknown, "The newer list may have one.")
        XCTAssertEqual(own("night", []).spoken(for: "night"), "No comics yet.")
        let kept = [mine("a", "Harbor")]
        XCTAssertEqual(own("", kept, isReading: true), .latest(kept), "The kept list shows at once.")
        XCTAssertEqual(own("night", kept, isReading: true), .unknown)
    }

    func testRecentSearchesKeepTheNewestOnce() {
        var recent = RecentSearches()
        for query in ["fox", "  Night   garden ", "x", "", "FOX"] { recent.add(query) }
        XCTAssertEqual(recent.queries, ["FOX", "Night garden"])
        for number in 1...9 { recent.add("query \(number)") }
        XCTAssertEqual(recent.queries.count, RecentSearches.limit)
        XCTAssertEqual(recent.queries.first, "query 9")
        recent.remove("QUERY 9")
        XCTAssertEqual(recent.queries.first, "query 8")
        XCTAssertEqual(RecentSearches(queries: recent.queries), recent)
        recent.clear()
        XCTAssertTrue(recent.queries.isEmpty)
    }

    func testCoverFilesAreNamedOnlyForPublishedCovers() throws {
        let storage = ComicCatalogAPI.origin.absoluteString + "/storage/v1/object/public/comic-assets/"
        let cover = try XCTUnwrap(URL(string: storage + "pub/1234567890123456789012/m/cover.webp"))
        XCTAssertEqual(CoverCacheLedger.fileName(for: cover), "1234567890123456789012_m_cover.webp")
        for other in [storage + "users/draft.webp", storage + "pub/1234567890123456789012/../x.webp",
                      "https://example.com/pub/1234567890123456789012/cover.webp"] {
            XCTAssertNil(CoverCacheLedger.fileName(for: try XCTUnwrap(URL(string: other))), other)
        }
        XCTAssertEqual([100, 240, 241, 5_000].map(CoverCacheLedger.pixels), [240, 240, 480, 2_048])
    }

    func testTheCoversNotShownForLongestGoFirst() {
        var ledger = CoverCacheLedger()
        let start = Date(timeIntervalSince1970: 1_800_000_000)
        for (offset, name) in ["a", "b", "c", "d"].enumerated() {
            ledger.stored(name, bytes: 30, now: start.addingTimeInterval(Double(offset)))
        }
        XCTAssertEqual(ledger.trim(toFit: 120), [])
        XCTAssertTrue(ledger.shown("a", now: start.addingTimeInterval(10)))
        XCTAssertFalse(ledger.shown("z", now: start))
        XCTAssertEqual(ledger.trim(toFit: 100), ["b", "c"])
        XCTAssertEqual(ledger.names, ["a", "d"])
        XCTAssertEqual(ledger.totalBytes, 60)
    }
}
