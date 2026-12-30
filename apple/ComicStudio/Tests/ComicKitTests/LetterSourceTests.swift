import XCTest
@testable import ComicKit

/// Whose letters a page shows, and how large the page is drawn with them.
final class LetterSourceTests: XCTestCase {
    private let answer = Data(#"{"doc":{}}"#.utf8)

    func testTheSameAnswerAgainIsTheSameBook() {
        let (one, again) = (LetterBook(answer: answer), LetterBook(answer: Data(answer)))
        XCTAssertEqual(one, again)
        XCTAssertEqual(Set([one, again]).count, 1)
        XCTAssertNotEqual(one, LetterBook(answer: Data(#"{"doc":[]}"#.utf8)))
        let page = { (book: LetterBook, page: String, language: String) in LetterSource(book: book, page: page, language: language) }
        XCTAssertEqual(page(one, "p1", "en"), page(again, "p1", "en"))
        XCTAssertNotEqual(page(one, "p1", "en"), page(one, "p1", "hi"))
        XCTAssertNotEqual(page(one, "p1", "en"), page(one, "p2", "en"))
    }

    func testAVersionSaysWhichBookItIsWhateverItsLinks() {
        let book = LetterBook(answer: answer, version: "0011")
        let renewed = LetterBook(answer: Data(#"{"doc":{},"urls":{"a":"b"}}"#.utf8), version: "0011")
        XCTAssertEqual(book, renewed)
        XCTAssertEqual(Set([book, renewed]).count, 1)
        XCTAssertNotEqual(book, LetterBook(answer: answer, version: "0012"))
        XCTAssertNotEqual(book, LetterBook(answer: answer))
    }

    /// The engine refuses what is over these, so the app must know them.
    func testTheEnginesLimitsAreTheOnesTheAppKnows() throws {
        let entry = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .appendingPathComponent("../../lettering/entry.ts").standardizedFileURL, encoding: .utf8)
        XCTAssertTrue(entry.contains("const MOST_LINES = \(LetterSource.mostLines);"))
        XCTAssertTrue(entry.contains("const MOST_LETTERS = 3_000;"))
        XCTAssertEqual(LetterSource.mostLetters, 3_000)
        XCTAssertTrue(LetterSource.isLettered([]))
        // JavaScript counts an emoji as two.
        XCTAssertTrue(LetterSource.isLettered([String(repeating: "🏮", count: 1_500)]))
        XCTAssertFalse(LetterSource.isLettered([String(repeating: "🏮", count: 1_500), "a"]))
    }

    private let phone = LetterPlace(width: 402, height: 874, scale: 3)
    private let shape = 2.0 / 3.0

    func testAPageIsAsWideAsItIsShown() {
        XCTAssertEqual(phone.shownWidth(aspect: shape), 402)
        XCTAssertEqual(LetterPlace(width: 874, height: 402, scale: 3).shownWidth(aspect: shape), 268, "on its side")
        XCTAssertEqual(LetterPlace(width: 0, height: 0, scale: 3).shownWidth(aspect: shape), 390, "before there is a screen")
        XCTAssertEqual(phone.shownWidth(aspect: .nan), 390)
    }

    /// Read to me's bar takes height from the page, but what decides whether it scrolls is the room without the bar.
    func testAPageThatScrollsIsDrawnAsWideAsItIsShown() {
        func place(_ width: Double, _ height: Double, _ kind: String, bar: Double = 0) -> LetterPlace {
            LetterPlace(width: width, height: height - bar, scale: 2,
                        alone: PageRoom(width: width, height: height, manner: PageManner(kind: kind)))
        }
        let cover = 9.0 / 16, long = 0.25
        let onItsSide = place(1_180, 776, "webtoon"), upright = place(820, 1_136, "webtoon")
        XCTAssertEqual(onItsSide.shownWidth(aspect: cover), 700)
        XCTAssertEqual(onItsSide.shownWidth(aspect: long), 700)
        XCTAssertEqual(upright.shownWidth(aspect: cover), 639, "all of the cover shows")
        XCTAssertEqual(upright.shownWidth(aspect: long), 700, "and the long pages after it scroll")
        XCTAssertEqual(place(393, 759, "comic").shownWidth(aspect: long), 393, "in any comic")
        XCTAssertEqual(place(1_180, 776, "comic").shownWidth(aspect: shape), 517, "any other page is whole")
        XCTAssertEqual(place(820, 1_136, "webtoon", bar: 300).shownWidth(aspect: cover), 470, "still whole, over the bar")

        XCTAssertTrue(onItsSide.room(aspect: cover) == (700, 100_000))
        XCTAssertTrue(upright.room(aspect: cover) == upright.room)
        XCTAssertTrue(upright.room(aspect: .nan) == upright.room)
        XCTAssertEqual(phone.shownWidth(aspect: long), 219, "where every page shows whole, as in a preview")
        XCTAssertEqual(upright.looking(close: true).shownWidth(aspect: long), 700)
    }

    func testAPageHasThePixelsOfTheScreen() {
        XCTAssertTrue(phone.pixels(aspect: shape) == (1_206, 1_809))
        XCTAssertTrue(phone.looking(close: true).pixels(aspect: shape) == (2_449, 3_674), "as close as the memory lets it")
        XCTAssertTrue(LetterPlace(width: 320, height: 568, scale: 2).pixels(aspect: shape) == (900, 1_350), "never coarser")
        XCTAssertTrue(phone.pixels(aspect: 0) == (1, 1))
    }

    func testNoPageTakesMoreThanItsMemory() {
        let sizes = [(1_032.0, 1_376.0), (402, 874), (1_376, 1_032), (3_840, 2_160), (10, 10)]
        for (width, height) in sizes {
            for aspect in [0.05, 0.4, shape, 1, 1.6, 19] {
                for pages in 1...2 {
                    let place = LetterPlace(width: width, height: height, scale: 2, pages: pages)
                    let (far, near) = (place.pixels(aspect: aspect), place.looking(close: true).pixels(aspect: aspect))
                    XCTAssertLessThan(Double(far.width * far.height), LetterPlace.mostPixels * 1.01)
                    XCTAssertLessThan(Double(near.width * near.height * pages), LetterPlace.mostPixelsClose * 1.01)
                    XCTAssertEqual(Double(far.width) / Double(far.height), aspect, accuracy: aspect * 0.05)
                    let scrolls = LetterPlace(width: width, height: height, scale: 2, isClose: true, pages: pages,
                                              alone: PageRoom(width: width, height: height, manner: PageManner(kind: "webtoon")))
                        .pixels(aspect: aspect)
                    XCTAssertLessThan(Double(scrolls.width * scrolls.height * pages), LetterPlace.mostPixelsClose * 1.01)
                }
            }
        }
    }

    func testAPageIsDrawnAgainOnlyWhenItShows() {
        let served = { (place: LetterPlace, other: LetterPlace, isOnScreen: Bool) in
            place.isServed(by: other, aspect: self.shape, isOnScreen: isOnScreen)
        }
        let near = phone.looking(close: true)
        XCTAssertTrue(served(phone, phone, true))
        XCTAssertFalse(served(near, phone, true), "somebody came closer")
        XCTAssertTrue(served(phone, near, true), "and went back: they may come again")
        XCTAssertFalse(served(phone, near, false), "the page before gives its memory back")
        XCTAssertTrue(served(LetterPlace(width: 390, height: 874, scale: 3), phone, true), "a hair narrower")
        XCTAssertFalse(served(LetterPlace(width: 874, height: 402, scale: 3), phone, true), "the lines are too thin now")
    }
}
