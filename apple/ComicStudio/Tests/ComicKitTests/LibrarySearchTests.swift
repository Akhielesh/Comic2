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
