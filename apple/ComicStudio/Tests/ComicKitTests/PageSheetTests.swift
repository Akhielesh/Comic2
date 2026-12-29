import XCTest
@testable import ComicKit

/// Which pages the app draws whole, from what, and where their panels are then.
final class PageSheetTests: XCTestCase {
    private let art = OfflineFixture.url("page-1.webp"), other = OfflineFixture.url("take-2.webp")

    private func letters(_ words: String = "Hello", page: String = "one", language: String = "en") -> LetterSource {
        LetterSource(book: LetterBook(answer: Data(words.utf8)), page: page, language: language)
    }

    func testASheetIsAnotherInAnotherLanguageOrOnceItsBookChanged() {
        let pictures = [PageSheet.Picture(name: "a", url: art), PageSheet.Picture(name: "b", url: other),
                        PageSheet.Picture(name: "a", url: other)]
        let sheet = PageSheet(letters: letters(), pictures: pictures)
        XCTAssertEqual(sheet.pictures.map(\.url), [art, other], "a name has one address, the first")
        XCTAssertEqual(sheet.url(of: "a"), art)
        XCTAssertNil(sheet.url(of: "c"))
        XCTAssertEqual(sheet, PageSheet(letters: letters(), pictures: pictures))
        for changed in [letters("Goodbye"), letters(page: "two"), letters(language: "hi")] {
            XCTAssertNotEqual(sheet, PageSheet(letters: changed, pictures: pictures))
        }
    }

    func testWhoPutsAPageTogether() {
        typealias Parts = PageMaker.Parts
        XCTAssertEqual(PageMaker(of: Parts()), .drawing)
        XCTAssertEqual(PageMaker(of: Parts(isFramed: true)), .sheet)
        XCTAssertEqual(PageMaker(of: Parts(isDesigned: true)), .sheet)
        XCTAssertEqual(PageMaker(of: Parts(isFramed: true, isDesigned: true)), .sheet)
        XCTAssertEqual(PageMaker(of: Parts(hasOverlays: true)), .sheet)
        for (what, parts) in [("motion", Parts(isFramed: true, isMoving: true)),
                              ("too many words", Parts(isDesigned: true, hasTooManyWords: true)),
                              ("too many words over a finished picture", Parts(hasTooManyWords: true)),
                              ("a sticker", Parts(isFramed: true, hasOverlays: true, hasStickers: true))] {
            XCTAssertEqual(PageMaker(of: parts), .web, what)
        }
    }

    func testAPanelIsWhereTheSheetHasIt() throws {
        let first = try XCTUnwrap(NarrationPlace(x: 0, y: 0, width: 1, height: 0.5))
        let second = try XCTUnwrap(NarrationPlace(x: 0, y: 0.5, width: 1, height: 0.5))
        let sheet = try SheetDrawing(Data("""
        {"v":1,"w":1000,"h":1600,"pictures":[],"list":[],"panels":[["b",0.1,0.5,0.8,0.4],["a",0.1,0.1,0.8,0.35],["c",0,0,1,1]]}
        """.utf8))
        let places = SheetPlaces(["a": first, "b": second], on: sheet.panels)
        XCTAssertEqual(places.places(of: [first, second]).map(\.y), [0.1, 0.5], "in the order they were asked for")
        XCTAssertEqual(places.place(of: first), NarrationPlace(x: 0.1, y: 0.1, width: 0.8, height: 0.35))
        let elsewhere = try XCTUnwrap(NarrationPlace(x: 0.3, y: 0.3, width: 0.2, height: 0.2))
        XCTAssertNil(places.place(of: elsewhere))

        XCTAssertEqual(SheetPlaces.measured.places(of: [first, second]), [first, second])
        XCTAssertEqual(SheetPlaces.none.places(of: [first, second]), [])
        XCTAssertEqual(SheetPlaces(["a": first], on: []), .none, "a sheet that is not drawn yet offers no panel")

        // Read to me: to the panel, and to the whole page where the sheet does not have it.
        XCTAssertEqual(places.wish(.panel(first)), .panel(try XCTUnwrap(places.place(of: first))))
        XCTAssertEqual(places.wish(.panel(elsewhere)), .wholePage)
        XCTAssertEqual(places.wish(.asked(elsewhere)), .asked(elsewhere), "it was found on the sheet")
        XCTAssertEqual(places.wish(.nothing), .nothing)
    }

    func testLookInsideShowsASheetWithAllItsPictures() throws {
        let sheet = PageSheet(letters: letters(), pictures: [.init(name: "a", url: art), .init(name: "b", url: other)])
        let page = try XCTUnwrap(LookInside.Page(number: 1, picture: nil, sheet: sheet, isWithheld: false, needsWebRenderer: false))
        XCTAssertEqual(page.files, [art, other])
        XCTAssertNil(LookInside.Page(number: 1, picture: art, sheet: PageSheet(letters: letters(), pictures: []),
                                     isWithheld: false, needsWebRenderer: false))

        var shelf = OfflineShelf()
        let slug = OfflineFixture.slugs[0]
        let snapshot = try XCTUnwrap(OfflineSnapshot(slug: slug, title: "Paper Moon", rating: "PG", data: Data([1]),
                                                     pictures: [art, other], pages: [[art, other]], recordings: []))
        _ = shelf.take(snapshot, now: Date())
        shelf.stored(try XCTUnwrap(OfflineFile.name(of: art)), bytes: 10, of: slug)
        XCTAssertEqual(shelf[slug]?.holds(page), false, "one of two")
        shelf.stored(try XCTUnwrap(OfflineFile.name(of: other)), bytes: 10, of: slug)
        XCTAssertEqual(shelf[slug]?.holds(page), true)
    }
}
