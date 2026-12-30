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
    }

    // MARK: Read to me's ring and view

    /// Where a reading begins once a part of the page has gone off the top.
    func testALineHasGoneWithItsPanelAndOnAPageOfOnePanelWithItsBalloon() throws {
        let whole = try XCTUnwrap(NarrationPlace(x: 0, y: 0, width: 1, height: 1))
        let half = try XCTUnwrap(NarrationPlace(x: 0, y: 0.5, width: 1, height: 0.5))
        let balloon = try XCTUnwrap(NarrationPlace(x: 0.1, y: 0.6, width: 0.3, height: 0.1))
        let drawing = try LetterDrawing(Data("""
        {"v":1,"w":1000,"h":1500,"list":[],"lines":[["a",0.1,0.6,0.3,0.1],["b",0.1,0.6,0.3,0.1],["c",0.1,0.6,0.3,0.1]]}
        """.utf8))
        let script = queue([("a", whole), ("b", half), ("c", nil), ("d", whole)]).script
        let places = SheetPlaces.measured.with(drawing.lines, of: "p1", in: "en")
        XCTAssertEqual(script.lines[0..<4].map { places.start(of: $0, in: script) }, [balloon, half, balloon, whole])
        XCTAssertNil(SheetPlaces.none.start(of: script.lines[1], in: script), "nothing is measured on this picture")
    }

    private func recorded(_ name: String) throws -> Data {
        let url = try XCTUnwrap(Bundle.module.url(forResource: name, withExtension: "json"))
        let fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
        return try JSONSerialization.data(withJSONObject: XCTUnwrap(fixture["drawing"]))
    }

    /// A reading that has begun, on line `line` of a page with these lines.
    private func queue(_ lines: [(key: String, place: NarrationPlace?)], at line: Int = 0, page: String = "p1",
                       edition: String = "en") -> NarrationQueue {
        let script = NarrationScript(edition: edition, pages: [
            .init(id: page, lines: lines.map { .init(key: $0.key, text: "Row!", language: edition, place: $0.place) }),
            .init(id: "p9", lines: lines.map { .init(key: $0.key, text: "Row!", language: edition, place: $0.place) })
        ])
        var queue = NarrationQueue()
        _ = queue.start(script, page: 0, line: script.lines[line].id)
        return queue
    }

    func testTheRingGoesRoundTheLinesOwnBalloon() throws {
        let letters = try LetterDrawing(recorded("letters-kinds"))
        let panel = try XCTUnwrap(NarrationPlace(x: 0, y: 0, width: 1, height: 0.5))
        let places = SheetPlaces.measured.with(letters.lines, of: "p1", in: "en")
        let lines = letters.lines.map { ($0.id, Optional(panel)) } + [("in_the_art", panel), ("nowhere", nil)]
        for (index, line) in letters.lines.enumerated() {
            XCTAssertEqual(places.mark(of: queue(lines, at: index), on: "p1"), .balloon(line.place))
        }
        XCTAssertEqual(places.mark(of: queue(lines, at: letters.lines.count), on: "p1"), .panel(panel), "its balloon is not known")
        XCTAssertNil(places.mark(of: queue(lines, at: letters.lines.count + 1), on: "p1"))

        // The same name for a line on another page, and the same line in another language, are other balloons.
        XCTAssertNil(places.mark(of: queue(lines), on: "p9"))
        XCTAssertEqual(places.mark(of: queue(lines, page: "p2"), on: "p2"), .panel(panel))
        XCTAssertEqual(places.mark(of: queue(lines, edition: "hi"), on: "p1"), .panel(panel))
        XCTAssertNil(places.mark(of: NarrationQueue(), on: "p1"), "nothing is read")
    }

    func testAPageThatIsOnePanelHasARingOnlyWhereTheBalloonIsKnown() throws {
        let page = try XCTUnwrap(NarrationPlace(x: 0, y: 0, width: 1, height: 1))
        let letters = try LetterDrawing(recorded("letters-kinds"))
        let places = SheetPlaces.measured.with(letters.lines, of: "p1", in: "en")
        XCTAssertEqual(places.mark(of: queue([("p1_l0", page)]), on: "p1"), .balloon(letters.lines[0].place))
        XCTAssertNil(places.mark(of: queue([("else", page)]), on: "p1"))
        XCTAssertNil(SheetPlaces.measured.mark(of: queue([("p1_l0", page)]), on: "p1"))
    }

    func testOnADesignedPageAWordUnderTheArtHasThePanelsRing() throws {
        let sheet = try SheetDrawing(recorded("pages-design-story_under"))
        let whole = try XCTUnwrap(NarrationPlace(x: 0, y: 0, width: 1, height: 0.25))
        let places = SheetPlaces([sheet.panels[0].id: whole], on: sheet.panels).with(sheet.drawing.lines, of: "p1", in: "en")
        // The two captions stand under the drawing; the other four lines are lettered on it.
        XCTAssertEqual(sheet.drawing.lines.count, 4)
        let lettered = try XCTUnwrap(sheet.drawing.lines.first)
        XCTAssertEqual(places.mark(of: queue([(lettered.id, whole)]), on: "p1"), .balloon(lettered.place))
        XCTAssertEqual(places.mark(of: queue([("p1_l0", whole)]), on: "p1"), .panel(try XCTUnwrap(places.place(of: whole))))
        XCTAssertFalse(sheet.drawing.lines.contains { $0.id == "p1_l0" })
    }

    func testWhatTheReadingAsksOfTheView() throws {
        let upper = try XCTUnwrap(NarrationPlace(x: 0, y: 0, width: 1, height: 0.5))
        let lower = try XCTUnwrap(NarrationPlace(x: 0, y: 0.5, width: 1, height: 0.5))
        let page = try XCTUnwrap(NarrationPlace(x: 0, y: 0, width: 1, height: 1))
        let drawing = try LetterDrawing(Data("""
        {"v":1,"w":1000,"h":1500,"list":[],"lines":[["a",0.1,0.1,0.2,0.1],["b",0.1,0.45,0.2,0.1],["c",0.1,0.8,0.2,0.1]]}
        """.utf8))
        let places = SheetPlaces.measured.with(drawing.lines, of: "p1", in: "en")
        func wish(_ lines: [(String, NarrationPlace?)], at line: Int, in places: SheetPlaces) -> ReadingPlace? {
            guard case .line(let place) = places.wish(of: queue(lines, at: line), on: "p1") else { return nil }
            return place
        }
        let lines: [(String, NarrationPlace?)] = [("a", upper), ("b", upper), ("c", lower)]
        for line in 0..<3 {
            let wish = try XCTUnwrap(wish(lines, at: line, in: places))
            XCTAssertEqual(wish.panel, line < 2 ? upper : lower)
            XCTAssertEqual(wish.balloon, drawing.lines[line].place)
            XCTAssertEqual(try XCTUnwrap(wish.reach).height, line < 2 ? 0.55 : 0.5, accuracy: 1e-9, "with the balloon over its edge")
        }
        // By the lines of the panel, or of a page that is one panel, or that has none.
        XCTAssertEqual((0..<3).map { wish(lines, at: $0, in: .measured)?.isInSecondHalf }, [false, true, false])
        for panel in [page, nil] {
            let lines = ["a", "b", "c", "d"].map { ($0, panel) }
            XCTAssertEqual((0..<4).map { wish(lines, at: $0, in: .measured)?.isInSecondHalf }, [false, false, true, true])
        }
        XCTAssertEqual(wish([("a", page)], at: 0, in: .measured)?.isInSecondHalf, false, "a page of one line has no half")
        // A line without a place stays by the one before it, and the first one by the next.
        let gaps = ["sfx", "a", "noise", "c"].map { ($0, Optional(page)) }
        XCTAssertEqual((0..<4).map { wish(gaps, at: $0, in: places)?.balloon }, [0, 0, 0, 2].map { drawing.lines[$0].place })

        // A sheet that does not have the panel, and a page that is not read.
        XCTAssertEqual(wish(lines, at: 0, in: .none), ReadingPlace(isInSecondHalf: false))
        XCTAssertEqual(places.wish(of: queue(lines), on: "p9"), .nothing)
        // In a pause that waits for Play the page is whole again, also where no panel is known.
        for lines in [lines, [("a", nil)]] {
            var queue = queue(lines)
            _ = queue.pause()
            XCTAssertEqual(places.wish(of: queue, on: "p1"), .wholePage)
        }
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
