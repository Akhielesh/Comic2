import Foundation
import XCTest
@testable import ComicKit

/// A comic's own page: its layout in the windows it is used in, the colours behind its cover, what it says in few words
/// and the pages it shows from the inside.
final class ComicPageTests: XCTestCase {
    private func metrics(_ width: CGFloat, _ height: CGFloat, isLandscape: Bool = false,
                         large: Bool = false) -> ComicPageMetrics {
        ComicPageMetrics(LibraryMetrics(width: width), height: height, isLandscape: isLandscape,
                         isAccessibilitySize: large)
    }

    // MARK: Layout

    func testTheCoverLeavesRoomForItsWordsOnIPhone() {
        // The page's own heights, between the bars: iPhone SE, a standard one, Pro Max.
        XCTAssertEqual(metrics(375, 554).cover, CGSize(width: 176, height: 264))
        XCTAssertEqual(metrics(393, 666).cover, CGSize(width: 208, height: 312))
        XCTAssertEqual(metrics(440, 760).cover, CGSize(width: 208, height: 312))
        XCTAssertEqual(metrics(375, 554, isLandscape: true).cover.width, 280)
        XCTAssertEqual(metrics(393, 666, isLandscape: true).cover, CGSize(width: 330, height: 220))
        // The narrowest window there is.
        XCTAssertEqual(metrics(320, 460, isLandscape: true).cover.width, 280)
        XCTAssertTrue(metrics(393, 666).isCentred)
        XCTAssertFalse(metrics(393, 666).isSideBySide)
    }

    func testAtTheLargestTextTheWordsComeFirst() {
        let sizes: [(CGFloat, CGFloat)] = [(320, 460), (375, 554), (393, 666), (440, 760), (1_024, 1_200)]
        for (width, height) in sizes {
            for isLandscape in [false, true] {
                let page = metrics(width, height, isLandscape: isLandscape, large: true)
                XCTAssertFalse(page.isSideBySide)
                XCTAssertFalse(page.isCentred)
                XCTAssertLessThanOrEqual(page.cover.height, height * 0.4 + 0.001)
                XCTAssertGreaterThan(page.cover.height, 0)
            }
        }
    }

    func testAWideWindowPutsTheCoverBesideTheWords() {
        for (width, height) in [(744, 980), (1_024, 1_200), (1_376, 880), (1_376, 420)] as [(CGFloat, CGFloat)] {
            for isLandscape in [false, true] {
                let library = LibraryMetrics(width: width)
                let page = metrics(width, height, isLandscape: isLandscape)
                XCTAssertTrue(page.isSideBySide)
                XCTAssertLessThanOrEqual(page.cover.height, height)
                // The words keep more than a third of the page, and the band ends before them.
                let words = library.contentWidth - page.cover.width - ComicPageMetrics.gap
                XCTAssertGreaterThan(words, library.contentWidth / 3)
                XCTAssertEqual(page.bandWidth(library), library.width - library.margin - words, accuracy: 0.001)
                XCTAssertLessThan(page.bandSideFade, page.bandWidth(library))
            }
        }
    }

    func testTheBandEndsBehindTheCover() {
        let page = metrics(393, 666)
        let height = page.bandHeight(under: 103)
        XCTAssertEqual(height, 103 + 12 + 0.8 * 312, accuracy: 0.001)
        XCTAssertEqual(page.bandWidth(LibraryMetrics(width: 393)), 393)
        XCTAssertEqual(page.bandSideFade, 0)
        // It begins to fade only once the bar is well over.
        for (width, bar) in [(375, 64), (393, 103), (440, 116)] as [(CGFloat, CGFloat)] {
            let page = metrics(width, width == 375 ? 554 : 700)
            XCTAssertGreaterThan(page.bandHeight(under: bar) - ComicPageMetrics.bandFade, bar)
        }
    }

    // MARK: Colours

    private func picture(_ side: Int = 64, _ colour: (Int, Int) -> (UInt8, UInt8, UInt8)) -> [UInt8] {
        (0..<side).flatMap { y in
            (0..<side).flatMap { x -> [UInt8] in
                let (red, green, blue) = colour(x, y)
                return [red, green, blue, 0]
            }
        }
    }

    func testAPlainCoverKeepsItsColour() throws {
        let grid = try XCTUnwrap(CoverColourGrid(rgbx: picture { _, _ in (20, 90, 200) }, width: 64, height: 64))
        XCTAssertEqual(grid.pixels.count, 64 * 64 * 4)
        for pixel in stride(from: 0, to: grid.pixels.count, by: 4) {
            XCTAssertEqual(Array(grid.pixels[pixel..<pixel + 4]), [20, 90, 200, 255])
        }
    }

    func testColoursStayWhereTheyAreAndHaveNoEdges() throws {
        // Dark over the top half, pale under it; red on the left, none on the right.
        let half = picture { x, y in (x < 32 ? 200 : 0, y < 32 ? 0 : 240, 0) }
        let made = try XCTUnwrap(CoverColourGrid(rgbx: half, width: 64, height: 64)).picture
        func at(_ x: Int, _ y: Int) -> SIMD3<Double> { made[y * 64 + x] }
        XCTAssertGreaterThan(at(2, 2).x, 190)
        XCTAssertLessThan(at(61, 2).x, 10)
        XCTAssertLessThan(at(2, 2).y, 10)
        XCTAssertGreaterThan(at(2, 61).y, 230)
        for y in 0..<64 {
            for x in 1..<64 { XCTAssertLessThan(abs(at(x, y).x - at(x - 1, y).x), 20, "\(x), \(y)") }
        }
    }

    func testAPictureThatIsNotWhatItSaysHasNoColours() {
        XCTAssertNil(CoverColourGrid(rgbx: [], width: 0, height: 0))
        XCTAssertNil(CoverColourGrid(rgbx: [1, 2, 3, 4], width: 1, height: 1))
        XCTAssertNil(CoverColourGrid(rgbx: Array(repeating: 9, count: 64 * 64 * 4 - 1), width: 64, height: 64))
        XCTAssertNotNil(CoverColourGrid(rgbx: Array(repeating: 9, count: 8 * 12 * 4), width: 8, height: 12))
    }

    func testTheBarsInkReadsOnEveryCover() throws {
        func veil(_ red: UInt8, _ green: UInt8, _ blue: UInt8, _ paper: CoverColourGrid.Paper) throws -> Double {
            try XCTUnwrap(CoverColourGrid(rgbx: picture { _, _ in (red, green, blue) }, width: 64, height: 64))
                .veil(over: 0.3, on: paper)
        }
        // A pale cover needs nothing under dark ink, a dark one nothing under light ink.
        XCTAssertEqual(try veil(250, 245, 235, .light), 0)
        XCTAssertEqual(try veil(15, 20, 60, .dark), 0)
        // The other way round some paper goes over it, and never so much that the colour is gone.
        for (cover, paper) in [((0, 0, 0), .light), ((30, 40, 140), .light), ((255, 255, 255), .dark),
                               ((250, 240, 215), .dark)] as [((UInt8, UInt8, UInt8), CoverColourGrid.Paper)] {
            let share = try veil(cover.0, cover.1, cover.2, paper)
            XCTAssertGreaterThan(share, 0.1)
            XCTAssertLessThan(share, 0.75)
        }
    }

    func testOnlyWhatIsBehindTheBarCounts() throws {
        let grid = try XCTUnwrap(CoverColourGrid(rgbx: picture { _, y in y < 32 ? (255, 255, 255) : (0, 0, 0) },
                                                 width: 64, height: 64))
        XCTAssertEqual(grid.veil(over: 0.2, on: .light), 0)
        XCTAssertGreaterThan(grid.veil(over: 1, on: .light), 0.3)
        XCTAssertGreaterThan(grid.veil(over: 0, on: .dark), 0.3)
    }

    // MARK: Words

    private func comic(creator: String? = nil, style: String? = "Watercolour", pages: Int? = 20,
                       readsRightToLeft: Bool = false) throws -> LibraryComic {
        let id = "Ab3dEf6hIj9kLm2nP"
        return LibraryComic(id: id, link: try XCTUnwrap(DreamStreamHosts.publicComicLink(id)), title: "The Paper Boat",
                            creator: creator, rating: "PG", style: style, pages: pages,
                            readsRightToLeft: readsRightToLeft)
    }

    func testTheLineUnderTheTitle() throws {
        XCTAssertEqual(ComicPageFacts.line(try comic()), "20 pages · Rated PG · Watercolour")
        XCTAssertEqual(ComicPageFacts.line(try comic(style: nil, pages: nil)), "Rated PG")
        XCTAssertEqual(ComicPageFacts.line(try comic(style: "Manga", pages: 1, readsRightToLeft: true)),
                       "1 page · Rated PG · Manga · Reads right to left")
        XCTAssertEqual(ComicPageFacts.byline(try comic(creator: "Asha Rao")), "By Asha Rao")
        XCTAssertEqual(ComicPageFacts.byline(try comic()), "Made in Comic Studio")
    }

    func testTheLineThatLeadsToTheSeries() throws {
        let issue = LibrarySamples.slug(2)
        func set(_ title: String, isCollection: Bool, _ numbers: [Int]) -> LibrarySeries {
            LibrarySeries(id: LibrarySamples.slug(isCollection ? 91 : 90), title: title, isCollection: isCollection,
                          issues: numbers.map { .init(comic: LibrarySamples.slug($0), number: $0) })
        }
        let series = set("Night Market", isCollection: false, [1, 2, 3, 4])
        let collection = set("Summer Nights", isCollection: true, [2, 7])
        let place = try XCTUnwrap(SeriesPlace(of: issue, in: LibraryCatalog(series: [collection, series])))
        XCTAssertEqual(place.id, series.id, "Its series before a collection it is in.")
        XCTAssertEqual(place.line, "Issue 2 of 4 · Night Market")
        XCTAssertEqual(place.spoken, "Issue 2 of 4 in Night Market")

        let story = try XCTUnwrap(SeriesPlace(of: issue, in: LibraryCatalog(series: [collection])))
        XCTAssertEqual(story.line, "In the collection Summer Nights", "A story has no number.")
        XCTAssertEqual(story.spoken, story.line)
        XCTAssertEqual(ComicPageFacts.row(story).name, "Collection")
        XCTAssertNil(SeriesPlace(of: LibrarySamples.slug(5), in: LibraryCatalog(series: [collection, series])))

        let named = SeriesPlace(series: series.id, title: "Night Market", number: 5, count: nil)
        XCTAssertEqual(named.line, "Issue 5 · Night Market", "Nobody says how many there are.")
        XCTAssertEqual(named.spoken, "Issue 5 in Night Market")
        XCTAssertEqual(SeriesPlace(series: series.id, title: "Night Market", number: 5, count: 4).line,
                       "Issue 5 · Night Market", "The count is older than the issue.")
        XCTAssertEqual(ComicPageFacts.row(named), .init(name: "Series", value: "Issue 5 · Night Market"))
    }

    func testTheLineUnderACoverSaysTheIssueFirst() {
        let line = IssueLine(number: 2, series: "Moon Pirates")
        XCTAssertEqual(line.text, "Issue 2 · Moon Pirates")
        XCTAssertEqual(line.spoken, "Issue 2 of Moon Pirates")
        // Whatever the room, the name loses its end and never the number.
        let long = IssueLine(number: 12, series: String(repeating: "Moon Pirates of the Quiet Sea ", count: 6))
        XCTAssertTrue(long.text.hasPrefix("Issue 12 · Moon Pirates of the"))
        XCTAssertTrue(long.spoken.hasSuffix("of the Quiet Sea "), "VoiceOver has room for all of it.")
        let comic = LibrarySamples.comic(2, "Salt and Stars", pages: 20)
        let catalog = LibraryCatalog(members: [comic], series: [
            LibrarySeries(id: LibrarySamples.slug(90), title: "Moon Pirates", isCollection: false,
                          issues: [.init(comic: comic.id, number: 2)])
        ])
        XCTAssertEqual(LibraryShelves.items([comic], in: catalog).first?.spokenFacts,
                       "Issue 2 of Moon Pirates. 20 pages · Rated PG", "What the line leaves out is still said.")
    }

    func testHowMuchIsLeft() {
        XCTAssertEqual(ComicPageFacts.left(from: 12, of: 20), "8 pages left")
        XCTAssertEqual(ComicPageFacts.left(from: 19, of: 20), "1 page left")
        XCTAssertEqual(ComicPageFacts.left(from: 20, of: 20), "Last page")
        XCTAssertEqual(ComicPageFacts.left(from: 21, of: 20), "Last page")
    }

    func testTheTableHoldsThePlaceOfTheLanguages() throws {
        func names(_ languages: [String]?, isWaiting: Bool) throws -> [String] {
            ComicPageFacts.rows(try comic(), pages: 20, languages: languages, readsRightToLeft: true,
                                isWaiting: isWaiting)
                .map { $0.name + ": " + ($0.value ?? "held") }
        }
        let known = ["Length: 20 pages", "Rating: PG", "Style: Watercolour", "Reading: Right to left"]
        XCTAssertEqual(try names(nil, isWaiting: true), known + ["Language: held"])
        XCTAssertEqual(try names(nil, isWaiting: false), known)
        XCTAssertEqual(try names(["English"], isWaiting: true), known + ["Language: English"])
        XCTAssertEqual(try names(["English", "Hindi"], isWaiting: false), known + ["Languages: English, Hindi"])
        XCTAssertEqual(try names([], isWaiting: false), known)
        XCTAssertEqual(ComicPageFacts.rows(try comic(style: nil, pages: nil), pages: nil, languages: nil,
                                           readsRightToLeft: false, isWaiting: false).map(\.name), ["Rating"])
    }

    // MARK: Look inside

    private func address(_ page: Int) throws -> URL {
        try XCTUnwrap(OfflineFile.url(of: "K1234567890abcdefghijk_p\(page)-0123456789ab.webp"))
    }

    private func page(_ number: Int, isWithheld: Bool = false, needsWeb: Bool = false) throws -> LookInside.Page? {
        LookInside.Page(number: number, picture: try address(number), isWithheld: isWithheld,
                        needsWebRenderer: needsWeb)
    }

    func testLookInsideShowsTheFirstPagesThatCanBeSeenHere() throws {
        XCTAssertNil(try page(0), "The cover is on the page already.")
        XCTAssertNil(try page(2, isWithheld: true))
        XCTAssertNil(try page(2, needsWeb: true))
        XCTAssertNil(LookInside.Page(number: 2, picture: nil, isWithheld: false, needsWebRenderer: false))
        let pages = try [7, 3, 1, 9, 5, 4].compactMap { try page($0) }
        XCTAssertEqual(LookInside.first(of: pages).map(\.number), [1, 3, 4, 5])
        XCTAssertEqual(LookInside.first(of: Array(pages.prefix(2))).map(\.number), [3, 7])
        XCTAssertEqual(LookInside.first(of: Array(pages.prefix(1))), [], "One page alone is no look inside.")
        XCTAssertEqual(LookInside.first(of: []), [])
    }

    func testAPageInsideIsAnotherOnceItsLettersChange() throws {
        func page(saying words: String) throws -> LookInside.Page? {
            let letters = LetterSource(book: LetterBook(answer: Data(words.utf8)), page: "one", language: "en")
            return LookInside.Page(number: 1, picture: try address(1), letters: letters, isWithheld: false,
                                   needsWebRenderer: false)
        }
        XCTAssertEqual(try page(saying: "Hello"), try page(saying: "Hello"))
        XCTAssertNotEqual(try page(saying: "Hello"), try page(saying: "Goodbye"))
        XCTAssertNotEqual(try page(saying: "Hello"), try self.page(1))
    }

    func testLookInsideFetchesNothingInLowDataMode() throws {
        let pages = try (1...4).compactMap { try page($0) }
        let here = Set([try address(2), try address(3)])
        for connection in [ReadingConnection.unmetered, .cellular] {
            XCTAssertEqual(LookInside.shown(pages, on: connection) { _ in false }, pages)
            XCTAssertTrue(LookInside.holdsPlace(pages: 12, on: connection))
        }
        for connection in [ReadingConnection.lowData, .offline] {
            XCTAssertEqual(LookInside.shown(pages, on: connection) { _ in false }, [])
            XCTAssertEqual(LookInside.shown(pages, on: connection) { here.isSuperset(of: $0.files) }.map(\.number), [2, 3])
            XCTAssertEqual(LookInside.shown(pages, on: connection) { $0.files.first == here.first }, [])
            XCTAssertFalse(LookInside.holdsPlace(pages: 12, on: connection))
        }
        XCTAssertFalse(LookInside.holdsPlace(pages: 2, on: .unmetered))
        XCTAssertFalse(LookInside.holdsPlace(pages: nil, on: .unmetered))
    }

    // MARK: Held for a moment

    func testAHoldLetsGoByItself() {
        let start = Date(timeIntervalSince1970: 1_000)
        var hold = BriefHold<String, Int>(limit: 2, lifetime: 120)
        hold.keep(1, for: "a", now: start)
        hold.keep(2, for: "b", now: start.addingTimeInterval(60))
        XCTAssertEqual(hold.value(for: "a", now: start.addingTimeInterval(119)), 1)
        XCTAssertNil(hold.value(for: "a", now: start.addingTimeInterval(120)))
        XCTAssertEqual(hold.nextEnd, start.addingTimeInterval(120))
        hold.expire(now: start.addingTimeInterval(120))
        XCTAssertEqual(hold.nextEnd, start.addingTimeInterval(180))
        XCTAssertEqual(hold.values(now: start.addingTimeInterval(121)), [2])
        hold.expire(now: start.addingTimeInterval(180))
        XCTAssertTrue(hold.isEmpty)
        XCTAssertNil(hold.nextEnd)
    }

    func testAHoldKeepsOnlyTheLatest() {
        let now = Date(timeIntervalSince1970: 1_000)
        var hold = BriefHold<String, Int>(limit: 2, lifetime: 120)
        for (value, key) in ["a", "b", "a", "c"].enumerated() { hold.keep(value, for: key, now: now) }
        XCTAssertNil(hold.value(for: "b", now: now))
        XCTAssertEqual(hold.values(now: now), [2, 3])
        hold.change("a", now: now) { $0 += 10 }
        hold.change("b", now: now) { $0 += 10 }
        XCTAssertEqual(hold.values(now: now), [12, 3])
        hold.forget("a")
        XCTAssertEqual(hold.values(now: now), [3])
        hold.forgetAll()
        XCTAssertTrue(hold.isEmpty)
    }
}
