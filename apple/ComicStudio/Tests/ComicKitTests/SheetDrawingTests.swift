import XCTest
@testable import ComicKit

/// Whole pages as the lettering engine wrote them down, read back and checked. The fixtures come from
/// lettering/proof/prove.mjs.
final class SheetDrawingTests: XCTestCase {
    private static let ink = #""c":[0,0,0,1]"#
    private static let picture = #"{"k":"picture","n":"a","s":[0,0,1,1],"x":0,"y":0,"w":10,"h":10}"#

    private func recorded(_ name: String) throws -> SheetDrawing {
        let url = try XCTUnwrap(Bundle.module.url(forResource: "pages-" + name, withExtension: "json"))
        let fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
        return try SheetDrawing(JSONSerialization.data(withJSONObject: XCTUnwrap(fixture["drawing"])))
    }

    private func all(_ commands: [LetterCommand]) -> [LetterCommand] {
        commands.flatMap { command -> [LetterCommand] in
            if case .layer(_, _, let inside) = command.action { return [command] + all(inside) }
            return [command]
        }
    }

    private func pictures(_ sheet: SheetDrawing) -> [LetterPicture] {
        all(sheet.drawing.commands).compactMap {
            if case .picture(let picture) = $0.action { return picture }
            return nil
        }
    }

    private func sheet(_ list: String = "[]", pictures: String = #"[["a",10,10]]"#, panels: String = "[]",
                       more: String = "") throws -> SheetDrawing {
        try SheetDrawing(Data(#"{"v":1,"w":1000,"h":1500,"pictures":\#(pictures),"panels":\#(panels)\#(more),"list":\#(list)}"#.utf8))
    }

    private func assertRefused(_ sheet: @autoclosure () throws -> SheetDrawing, _ message: String = "", line: UInt = #line) {
        XCTAssertThrowsError(try sheet(), message, line: line) { XCTAssertEqual($0 as? SheetDrawing.Cannot, .drawing, message, line: line) }
    }

    func testAPageInFramesNamesItsPicturesAndPlacesItsPanels() throws {
        let page = try recorded("frames-other-pictures")
        XCTAssertEqual(page.pictures.map { $0.name.split(separator: "/").last }, ["take-2.webp", "page-1.webp", "lamp.webp"])
        XCTAssertNil(page.drawn, "the frames show parts of the drawing, wherever its edges are")
        XCTAssertEqual(page.panels.map(\.id), ["p1_p0", "p1_p1", "p1_p2", "p1_p3"])
        XCTAssertEqual(page.panels[0].frame, LetterFrame(x: 0.03, y: 0.02, width: 0.94, height: 0.3))
        let shown = pictures(page)
        XCTAssertEqual(shown.count, 4)
        XCTAssertTrue(shown.contains { $0.part.width < 1 }, "a frame shows a part")
        XCTAssertTrue(all(page.drawing.commands).filter { if case .picture = $0.action { return true } else { return false } }
            .allSatisfy { !$0.clips.isEmpty }, "and keeps it inside")
    }

    func testADesignedPageHasItsDrawingWholeAndRoomBetweenItsLetters() throws {
        let page = try recorded("design-story_under")
        XCTAssertEqual(page.drawn?.name, page.pictures.first?.name)
        XCTAssertEqual(try XCTUnwrap(page.drawn).aspect, 2.0 / 3, accuracy: 0.001)
        XCTAssertGreaterThan(page.drawing.height, 1_500, "paper around it and words under it")
        let words = all(page.drawing.commands).compactMap { command -> LetterText? in
            if case .text(let text, _) = command.action { return text }
            return nil
        }
        XCTAssertTrue(words.contains { $0.gap > 0 && $0.words == "THE PAPER LIGHTHOUSE  ·  THE TIDE" })
        XCTAssertTrue(words.contains { $0.words == "Night on the paper sea." })
        // The first panel's caption stands under the drawing, so the panel reaches down to it.
        XCTAssertGreaterThan(page.panels[0].frame.height, 0.8)
    }

    func testOverlaysSayHowTheyMixWithThePage() throws {
        let commands = all(try recorded("overlays-pictures").drawing.commands) + all(try recorded("overlays-shapes").drawing.commands)
        XCTAssertEqual(Set(commands.map(\.blend)), [.normal, .multiply, .screen, .overlay])
        XCTAssertTrue(commands.contains { if case .layer(_, let opacity, _) = $0.action { return opacity < 1 } else { return false } })
    }

    func testTheCastPageShowsAPictureForEachOfThem() throws {
        let page = try recorded("cast-4")
        XCTAssertEqual(page.pictures.count, 4)
        XCTAssertEqual([page.drawing.width, page.drawing.height], [1_000, 1_500])
        XCTAssertTrue(page.panels.isEmpty)
        XCTAssertNil(page.drawn)
    }

    func testTheStorySoFarNeedsNoPicture() throws {
        let page = try recorded("previously")
        XCTAssertEqual(page.pictures, [])
        XCTAssertTrue(page.panels.isEmpty)
        let words = all(page.drawing.commands).compactMap { command -> String? in
            if case .text(let text, _) = command.action { return text.words }
            return nil
        }
        XCTAssertEqual(words.first, RecapPage.title)
        XCTAssertEqual(words.last, "began to hum.", "all of it")
    }

    func testAPageTheAppDoesNotDrawSaysWhy() {
        let answers: [(String, SheetDrawing.Cannot)] = [("sticker", .sticker), ("effect", .effect), ("words", .words), ("picture", .picture),
                                                        ("drawing", .drawing), ("something newer", .drawing)]
        for (word, reason) in answers {
            XCTAssertThrowsError(try SheetDrawing(Data(#"{"v":1,"cannot":"\#(word)"}"#.utf8))) {
                XCTAssertEqual($0 as? SheetDrawing.Cannot, reason)
            }
        }
        for data in ["", "null", "{}", #"{"v":2,"cannot":"sticker"}"#, #"{"v":1,"w":1000,"h":1500,"list":[]}"#,
                     #"{"v":1,"w":1000,"h":1500,"pictures":[],"panels":[]}"#] {
            assertRefused(try SheetDrawing(Data(data.utf8)), data)
        }
    }

    func testPicturesAreCheckedBeforeAnythingIsLoaded() throws {
        XCTAssertEqual(try sheet("[\(Self.picture)]").drawing.commands.count, 1)
        XCTAssertNoThrow(try sheet("[\(Self.picture.replacingOccurrences(of: "[0,0,1,1]", with: "[0.4,0,0.600001,1]"))]"), "rounded")
        for (right, wrong) in [
            (#""n":"a""#, #""n":"b""#),                   // not among the page's pictures
            (#""n":"a","#, ""),
            ("[0,0,1,1]", "[0,0,1]"), ("[0,0,1,1]", "[0,0,1.1,1]"), ("[0,0,1,1]", "[0.5,0,0.6,1]"),
            ("[0,0,1,1]", "[-0.1,0,1,1]"), ("[0,0,1,1]", "[0,0,0,1]"),
            (#""w":10"#, #""w":0"#), (#""h":10"#, #""h":-10"#), (#""x":0"#, #""x":1e9"#),
            (#""h":10"#, #""h":10,"a":1.5"#), (#""h":10"#, #""h":10,"b":"hue""#), (#""h":10"#, #""h":10,"b":"normal""#)
        ] {
            XCTAssertTrue(Self.picture.contains(right))
            assertRefused(try sheet("[\(Self.picture.replacingOccurrences(of: right, with: wrong))]"), wrong)
        }
        for list in [#"[["a",10,10],["a",10,10]]"#, #"[["",10,10],["a",10,10]]"#, #"[["a",0,10]]"#, #"[["a",10,-1]]"#, #"[["a",10]]"#, #"[[1,10,10]]"#, "{}"] {
            assertRefused(try sheet(pictures: list), list)
        }
        let many = { (count: Int) in "[" + (0..<count).map { #"["p\#($0)",1,1]"# }.joined(separator: ",") + "]" }
        XCTAssertNoThrow(try sheet(pictures: many(LetterDrawing.Limits.pictures)))
        assertRefused(try sheet(pictures: many(LetterDrawing.Limits.pictures + 1)))
    }

    /// The engine's `letters` draws over a picture that is there already. One of its own would be a mistake.
    func testLettersAloneHaveNoPictures() {
        XCTAssertThrowsError(try LetterDrawing(Data(#"{"v":1,"w":1000,"h":1500,"pictures":[["a",10,10]],"list":[\#(Self.picture)]}"#.utf8)))
    }

    func testWordsAndCutsAreNeverMixedWithWhatIsUnderThem() throws {
        let words = #"{"k":"text","t":"Row","font":"F","size":9,"weight":400,"x":0,"y":0,"at":0,"gap":2,\#(Self.ink)}"#
        guard case .text(let text, _) = try sheet("[\(words)]").drawing.commands[0].action else { return XCTFail("words") }
        XCTAssertEqual(text.gap, 2)
        assertRefused(try sheet("[\(words.replacingOccurrences(of: #""gap":2"#, with: #""b":"screen""#))]"))
        assertRefused(try sheet(#"[{"k":"cut","p":[],"b":"screen"}]"#))
        XCTAssertEqual(try sheet(#"[{"k":"fill","p":[],"even":true,"b":"screen",\#(Self.ink)}]"#).drawing.commands[0].blend, .screen)
        guard case .fill(let path, _) = try sheet(#"[{"k":"fill","p":[],"even":true,\#(Self.ink)}]"#).drawing.commands[0].action else {
            return XCTFail("a fill")
        }
        XCTAssertTrue(path.isEvenOdd)
    }

    func testAPanelStaysOnTheSheet() throws {
        let page = try sheet(panels: #"[["over",-0.1,0.2,1.3,0.5],["off",1.1,0,0.4,0.4],["in",0.25,0.25,0.5,0.5]]"#)
        XCTAssertEqual(page.panels.map(\.id), ["over", "in"])
        let frame = page.panels[0].frame
        XCTAssertEqual([frame.x, frame.y, frame.width], [0, 0.2, 1])
        XCTAssertEqual(frame.height, 0.5, accuracy: 1e-9)
        assertRefused(try sheet(panels: #"[["a",0,0,1]]"#))
    }

    func testTheLinesOfAWholePageStandInItsPanels() throws {
        let framed = try recorded("frames-other-pictures")
        XCTAssertEqual(framed.drawing.lines.count, 6)
        for line in framed.drawing.lines {
            let (x, y) = (line.place.x + line.place.width / 2, line.place.y + line.place.height / 2)
            XCTAssertTrue(framed.panels.contains {
                ($0.frame.x...$0.frame.x + $0.frame.width).contains(x) && ($0.frame.y...$0.frame.y + $0.frame.height).contains(y)
            }, line.id)
        }
        // On a designed page they lie on the drawing, which is smaller than the sheet and above its captions.
        let designed = try recorded("design-story_under")
        XCTAssertEqual(designed.drawing.lines.map(\.id).sorted(), ["p1_l1", "p1_l2", "p1_l3", "p1_l5"], "its two captions are set in type")
        XCTAssertTrue(designed.drawing.lines.allSatisfy { $0.place.x > 0.07 && $0.place.y + $0.place.height < 0.84 })
        XCTAssertEqual(try recorded("cast-4").drawing.lines, [])
        XCTAssertEqual(try recorded("previously").drawing.lines, [])
    }

    func testAWrongPlaceCostsThePageNothing() throws {
        for list in ["7", #"[["a",0.1]]"#, #"[["a",2,2,1,1]]"#, #"[null]"#] {
            XCTAssertEqual(try sheet("[\(Self.picture)]", more: #","lines":\#(list)"#).drawing.lines, [], list)
        }
        XCTAssertEqual(try sheet(more: #","lines":[["a",0.1,0.2,0.3,0.4],"b"]"#).drawing.lines.map(\.id), ["a"])
    }

    func testTheDrawingIsOneOfThePictures() throws {
        let page = try sheet(more: #","drawn":["a",0.5]"#)
        XCTAssertEqual(page.drawn, SheetDrawing.Drawn(name: "a", aspect: 0.5))
        XCTAssertFalse(page.drawn!.isAnother(than: 0.503))
        XCTAssertTrue(page.drawn!.isAnother(than: 0.51))
        XCTAssertFalse(page.drawn!.isAnother(than: 0), "a file of no shape changes nothing")
        assertRefused(try sheet(more: #","drawn":["b",0.5]"#))
        assertRefused(try sheet(more: #","drawn":["a",0]"#))
    }

    func testAPictureIsReadNoLargerThanItIsDrawn() {
        let drawing = SheetDrawing.Picture(name: "a", across: 1_000, down: 1_500)
        XCTAssertEqual(drawing.pixels(aspect: 2.0 / 3, scale: 1.206), 1_809)
        // Four times enlarged in its frame, on a sheet looked at from close by.
        let corner = SheetDrawing.Picture(name: "a", across: 4_000, down: 6_000)
        XCTAssertEqual(corner.pixels(aspect: 2.0 / 3, scale: 2.4), 3_465, "eight million pixels")
        XCTAssertEqual(corner.pixels(aspect: 0.2, scale: 2.4), 4_096)
        XCTAssertEqual(SheetDrawing.Picture(name: "a", across: 0.1, down: 0.1).pixels(aspect: 1, scale: 1), 1)
        XCTAssertGreaterThan(drawing.pixels(aspect: 0, scale: 1), 1_000)
    }

    func testAPageHasARoomBeforeAnythingIsLaidOut() {
        XCTAssertTrue(LetterPlace(width: 402, height: 874, scale: 3).room == (402, 874))
        XCTAssertTrue(LetterPlace(width: 0, height: 0, scale: 3).room == (390, 100_000))
    }
}
