import XCTest
@testable import ComicKit

/// What the lettering engine wrote down, read back and checked. The fixtures come from lettering/proof/prove.mjs.
final class LetterDrawingTests: XCTestCase {
    private func recorded(_ name: String) throws -> LetterDrawing {
        let url = try XCTUnwrap(Bundle.module.url(forResource: "letters-" + name, withExtension: "json"))
        let fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
        return try LetterDrawing(JSONSerialization.data(withJSONObject: XCTUnwrap(fixture["drawing"])))
    }

    /// Every command, those inside layers too.
    private func all(_ commands: [LetterCommand]) -> [LetterCommand] {
        commands.flatMap { command -> [LetterCommand] in
            if case .layer(_, _, let inside) = command.action { return [command] + all(inside) }
            return [command]
        }
    }

    private func texts(_ drawing: LetterDrawing) -> [LetterText] {
        all(drawing.commands).compactMap {
            if case .text(let text, _) = $0.action { return text }
            return nil
        }
    }

    private func drawing(_ list: String, size: String = "\"w\":1000,\"h\":1500", version: Int = 1) throws -> LetterDrawing {
        try LetterDrawing(Data("{\"v\":\(version),\(size),\"list\":\(list)}".utf8))
    }

    private func assertRefused(_ list: String, _ refusal: LetterDrawing.Refusal = .notUnderstood, line: UInt = #line) {
        XCTAssertThrowsError(try drawing(list), line: line) { XCTAssertEqual($0 as? LetterDrawing.Refusal, refusal, line: line) }
    }

    func testAPageOfBalloonsIsReadWhole() throws {
        let page = try recorded("kinds")
        XCTAssertEqual([page.width, page.height], [1_000, 1_500])
        let words = texts(page)
        XCTAssertEqual(words.map(\.words).joined(separator: " "), """
        NIGHT ON THE PAPER SEA. DID YOU HEAR THE LAMP? IT HUMS WHEN THE TIDE IS NEAR. HE NEVER LISTENS TO LAMPS. \
        QUIET NOW… IT KNOWS OUR NAMES. ROW! ROW FOR THE LIGHT! KRAKOOM KRAKOOM
        """, "a sound effect lies on its own shadow")
        XCTAssertTrue(words.allSatisfy { $0.family.hasPrefix("DSL ") && $0.size > 10 && !$0.isRightToLeft })
        XCTAssertTrue(words.contains(where: \.isItalic), "the whisper leans")
        XCTAssertTrue(all(page.commands).contains {
            if case .stroke(_, _, let pen) = $0.action { return !pen.dash.isEmpty && pen.width > 1 }
            return false
        }, "the whisper's outline is dashed")
    }

    func testLayersCutsAndGradientsAreRead() throws {
        let commands = all(try recorded("look-sci-fi").commands)
        var layers = 0, cuts = 0, gradients = 0
        for command in commands {
            switch command.action {
            case .layer(let frame, let opacity, let inside):
                layers += 1
                XCTAssertTrue(frame.width > 0 && (0...1).contains(opacity) && !inside.isEmpty)
            case .cut: cuts += 1
            case .fill(_, .gradient(_, _, let stops, _)), .text(_, .gradient(_, _, let stops, _)):
                gradients += 1
                XCTAssertEqual(stops.map(\.place), stops.map(\.place).sorted())
            default: break
            }
        }
        XCTAssertTrue(layers > 0 && cuts > 0 && gradients > 0, "\(layers) \(cuts) \(gradients)")
        XCTAssertTrue(all(try recorded("look-zine").commands).contains { !$0.clips.isEmpty })
        XCTAssertFalse(texts(try recorded("cover-magazine")).isEmpty)
    }

    func testArabicWordsRunFromTheRight() throws {
        let words = texts(try recorded("words-ar"))
        XCTAssertTrue(words.contains { $0.isRightToLeft && $0.family == "Noto Naskh Arabic" })
    }

    func testEveryKindOfPathStep() throws {
        let page = try drawing("""
        [{"k":"fill","p":[0,1,2,1,3,4,2,5,6,7,8,3,9,10,11,12,13,14,4],"c":[255,0,51,0.5],"m":[1,0,0,1,20,30]}]
        """)
        let point = { LetterPoint(x: $0, y: $1) }
        XCTAssertEqual(page.commands, [LetterCommand(
            action: .fill(LetterPath(steps: [.move(point(1, 2)), .line(point(3, 4)), .quad(point(5, 6), to: point(7, 8)),
                                             .curve(point(9, 10), point(11, 12), to: point(13, 14)), .close]),
                          .colour(LetterColour(red: 1, green: 0, blue: 0.2, opacity: 0.5))),
            matrix: LetterMatrix(a: 1, b: 0, c: 0, d: 1, tx: 20, ty: 30), clips: []
        )])
    }

    func testAPageWithoutWordsIsAnEmptyDrawing() throws {
        XCTAssertEqual(try drawing("[]").commands, [])
    }

    func testStopsAreInOrderAndALineWithoutWidthIsLeftOut() throws {
        let page = try drawing("""
        [{"k":"fill","p":[],"g":{"x1":0,"y1":0,"x2":0,"y2":9,"stops":[[1,0,0,0,1],[0.5,1,0,0,1],[0.5,2,0,0,1],[0,3,0,0,1]]}},
         {"k":"stroke","p":[],"c":[0,0,0,1],"w":0,"join":"round","cap":"butt"},
         {"k":"stroke","p":[],"c":[0,0,0,1],"w":2,"join":"round","cap":"round","dash":[0,0]}]
        """)
        XCTAssertEqual(page.commands.count, 2)
        guard case .fill(_, .gradient(_, _, let stops, 1)) = page.commands[0].action,
              case .stroke(_, _, let pen) = page.commands[1].action else { return XCTFail("\(page.commands)") }
        XCTAssertEqual(stops.map { ($0.colour.red * 255).rounded() }, [3, 1, 2, 0])
        XCTAssertEqual(pen, LetterPen(width: 2, join: .round, cap: .round, dash: []))
    }

    func testWhatIsNotUnderstoodIsRefusedWhole() throws {
        let ink = #""c":[0,0,0,1]"#
        let words = #""k":"text","t":"Row","font":"DSL Kalam","size":20,"weight":400,"x":1,"y":2,"at":0.5,\#(ink)"#
        XCTAssertNoThrow(try drawing("[{\(words)}]"))
        for wrong in [
            #"{"k":"blur","p":[],\#(ink)}"#,
            #"{"k":"fill",\#(ink)}"#,
            #"{"k":"fill","p":[]}"#,
            #"{"k":"fill","p":[],\#(ink),"g":{"x1":0,"y1":0,"x2":0,"y2":9,"stops":[[0,0,0,0,1]]}}"#,
            #"{"k":"fill","p":[],"g":{"x1":0,"y1":0,"x2":0,"y2":9,"stops":[]}}"#,
            #"{"k":"fill","p":[],"c":[0,0,300,1]}"#,
            #"{"k":"fill","p":[],"c":[0,0,0,2]}"#,
            #"{"k":"fill","p":[],"c":[0,0,0]}"#,
            #"{"k":"fill","p":[1,2,3],\#(ink)}"#,          // starts with a line
            #"{"k":"fill","p":[0,1,2,1,3],\#(ink)}"#,       // half a step
            #"{"k":"fill","p":[0,1,2,7],\#(ink)}"#,         // an unknown step
            #"{"k":"fill","p":[0,1,2,1,1e9,0],\#(ink)}"#,   // far off the page
            #"{"k":"fill","p":[0,1,1e999],\#(ink)}"#,       // no number at all
            #"{"k":"fill","p":[],\#(ink),"m":[1,0,0,1,0]}"#,
            #"{"k":"stroke","p":[],\#(ink),"w":3,"join":"wavy","cap":"butt"}"#,
            #"{"k":"stroke","p":[],\#(ink),"w":3,"join":"round","cap":"butt","dash":[-1]}"#,
            #"{"k":"layer","x":0,"y":0,"w":-5,"h":5,"a":1,"list":[]}"#,
            #"{"k":"layer","x":0,"y":0,"w":5,"h":5,"a":1}"#,
            "{\(words.replacingOccurrences(of: #""size":20"#, with: #""size":0"#))}",
            "{\(words.replacingOccurrences(of: #""weight":400"#, with: #""weight":0"#))}",
            "{\(words.replacingOccurrences(of: #""at":0.5"#, with: #""at":3"#))}",
            "{\(words.replacingOccurrences(of: #""t":"Row","#, with: ""))}"
        ] {
            assertRefused("[{\(words)},\(wrong)]")
        }
        for data in ["", "null", "{}", "[1,2]", "{\"v\":1", #"{"v":1,"w":1000,"h":1500}"#] {
            XCTAssertThrowsError(try LetterDrawing(Data(data.utf8)), data)
        }
        XCTAssertThrowsError(try drawing("[]", version: 2))
        for size in ["\"w\":0,\"h\":1500", "\"w\":1000,\"h\":-3", "\"w\":1000,\"h\":2e5"] {
            XCTAssertThrowsError(try drawing("[]", size: size), size)
        }
    }

    func testTooMuchIsRefusedBeforeItIsPainted() {
        let one = #"{"k":"cut","p":[]}"#
        let many = { "[" + Array(repeating: $0, count: $1).joined(separator: ",") + "]" }
        assertRefused(many(one, LetterDrawing.Limits.commands + 1), .tooMuch)
        // The numbers count together, over all the paths.
        let long = #"{"k":"cut","p":[0,0,0\#(String(repeating: ",1,0,0", count: 33_333))]}"#
        XCTAssertNoThrow(try drawing(many(long, 3)))
        assertRefused(many(long, 5), .tooMuch)
        let words = String(repeating: "a", count: LetterDrawing.Limits.textLength + 1)
        assertRefused(#"[{"k":"text","t":"\#(words)","font":"F","size":9,"weight":400,"x":0,"y":0,"at":0,"c":[0,0,0,1]}]"#, .tooMuch)
        XCTAssertThrowsError(try LetterDrawing(Data(count: LetterDrawing.Limits.bytes + 1))) {
            XCTAssertEqual($0 as? LetterDrawing.Refusal, .tooMuch)
        }
        assertRefused(#"[{"k":"cut","p":[],"clip":\#(many(#"{"p":[]}"#, 9))}]"#, .tooMuch)
    }

    func testSheetsInsideSheetsStopEarly() {
        let nested = { (depth: Int) in
            String(repeating: #"[{"k":"layer","x":0,"y":0,"w":5,"h":5,"a":1,"list":"#, count: depth) + "[]"
                + String(repeating: "}]", count: depth)
        }
        XCTAssertNoThrow(try drawing(nested(LetterDrawing.Limits.layers)))
        assertRefused(nested(LetterDrawing.Limits.layers + 1), .tooMuch)
        XCTAssertThrowsError(try drawing(nested(200)))
    }

    // MARK: Where the lines stand

    private func lines(_ list: String) throws -> [LetterDrawing.Line] {
        let page = try LetterDrawing(Data(#"{"v":1,"w":1000,"h":1500,"list":[{"k":"cut","p":[]}],"lines":\#(list)}"#.utf8))
        XCTAssertEqual(page.commands.count, 1, "the page is painted, whatever is wrong with its places")
        return page.lines
    }

    func testEveryLineOfAPageHasItsPlace() throws {
        let page = try recorded("kinds")
        XCTAssertEqual(page.lines.map(\.id), (0..<6).map { "p1_l\($0)" })
        XCTAssertEqual(try recorded("words-ar").lines.count, 6)
        // The caption's box is drawn at 60, 60 and is 360 by 47, with half of its line around it.
        let caption = page.lines[0].place
        XCTAssertEqual(caption.x * 1_000, 58.6, accuracy: 0.01)
        XCTAssertEqual(caption.y * 1_500, 58.6, accuracy: 0.01)
        XCTAssertEqual(caption.width * 1_000, 362.8, accuracy: 0.01)
        XCTAssertEqual(caption.height * 1_500, 49.8, accuracy: 0.01)
        XCTAssertTrue(page.lines.allSatisfy { $0.place.height < 0.1 }, "the tails, which are a fifth of the page, do not count")
        XCTAssertEqual(try recorded("cover-magazine").lines, [], "a title is no balloon")
    }

    func testATurnedBalloonAndLinkedOnesHavePlacesOfTheirOwn() throws {
        let page = try recorded("joined")
        XCTAssertEqual(page.lines.count, 6)
        XCTAssertEqual(Set(page.lines.map(\.id)).count, 6)
        // Turned by 14 degrees it is much taller than the line of words in it.
        let turned = try XCTUnwrap(page.lines.first { $0.id == "p1_l5" }).place
        XCTAssertGreaterThan(turned.height * 1_500, turned.width * 1_000 * 0.3)
    }

    func testAPlaceThatIsWrongIsLeftOut() throws {
        let good = #"["a",0.1,0.2,0.3,0.4]"#
        for wrong in [
            "null", "7", "[]", #"["b"]"#, #"["b",0.1,0.2,0.3]"#, #"["b",0.1,0.2,0.3,0.4,0.5]"#, #"["b",0.1,0.2,"wide",0.4]"#,
            "[1,0.1,0.2,0.3,0.4]", #"["",0.1,0.2,0.3,0.4]"#, #"{"id":"b"}"#,
            #"["b",1.2,0.2,0.3,0.4]"#, #"["b",0.1,-0.9,0.3,0.4]"#,     // beside the page
            #"["b",0.1,0.2,0,0.4]"#, #"["b",0.1,0.2,0.3,-0.4]"#        // without an area
        ] {
            XCTAssertEqual(try lines("[\(wrong),\(good)]").map(\.id), ["a"], wrong)
        }
        // Nobody can tell which of two is the line's own.
        XCTAssertEqual(try lines(#"[["b",0.1,0.2,0.3,0.4],\#(good),["b",0.5,0.2,0.3,0.4]]"#).map(\.id), ["a"])
        for list in ["null", "[]", "{}", "7", #""a""#] { XCTAssertEqual(try lines(list), [], list) }
        XCTAssertEqual(try drawing("[]").lines, [], "an engine that says nothing of them")
    }

    func testAPlaceOverTheEdgeIsCutToThePage() throws {
        let place = try XCTUnwrap(try lines(#"[["a",-0.05,0.95,0.3,0.2]]"#).first).place
        XCTAssertEqual(place, NarrationPlace(x: 0, y: 0.95, width: 0.25, height: 0.05))
    }

    func testMorePlacesThanThereCanBeLinesAreNotBelieved() throws {
        let many = { (count: Int) in "[" + (0..<count).map { #"["l\#($0)",0.1,0.2,0.3,0.4]"# }.joined(separator: ",") + "]" }
        XCTAssertEqual(try lines(many(LetterDrawing.Limits.lines)).count, LetterDrawing.Limits.lines)
        XCTAssertEqual(try lines(many(LetterDrawing.Limits.lines + 1)), [])
    }
}
