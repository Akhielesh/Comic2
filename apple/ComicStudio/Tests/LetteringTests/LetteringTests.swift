import ComicKit
@testable import ComicLettering
import CoreGraphics
import CoreText
import Foundation
import ImageIO
import XCTest

/// The engine, the typefaces and the painter as the app ships them, on a Mac: the pages of lettering/proof, compared
/// with what the web's own renderer made of them there.
final class LetteringTests: XCTestCase {
    private struct Fixture {
        let letters: LetterSource
        let aspect: Double
        let shownWidth: Int
        let drawing: LetterDrawing
    }

    private static let project = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    private static let files = LetterFiles(folder: project.appendingPathComponent("ComicStudio/Lettering"))
    private let teal = (red: 0x2a, green: 0x9d, blue: 0x8f)

    private func fixture(_ name: String) throws -> Fixture {
        let file = Self.project.appendingPathComponent("Tests/ComicKitTests/Fixtures/letters-\(name).json")
        let written = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
        let answer = try XCTUnwrap(written["answer"] as? String)
        return Fixture(letters: LetterSource(book: LetterBook(answer: Data(answer.utf8)), page: try XCTUnwrap(written["page"] as? String),
                                             language: try XCTUnwrap(written["language"] as? String)),
                       aspect: try XCTUnwrap(written["aspect"] as? Double), shownWidth: try XCTUnwrap(written["shown"] as? Int),
                       drawing: try LetterDrawing(JSONSerialization.data(withJSONObject: XCTUnwrap(written["drawing"]))))
    }

    /// Where a page's lines of words stand, those inside layers too.
    private func lines(_ commands: [LetterCommand]) -> [(words: String, size: Double, place: CGPoint)] {
        commands.flatMap { command -> [(words: String, size: Double, place: CGPoint)] in
            switch command.action {
            case .text(let text, _):
                let (m, at) = (command.matrix, text.origin)
                return [(text.words, text.size, CGPoint(x: m.a * at.x + m.c * at.y + m.tx, y: m.b * at.x + m.d * at.y + m.ty))]
            case .layer(_, _, let inside): return lines(inside)
            default: return []
            }
        }
    }

    // MARK: The engine

    func testTheEnginePlansAPageAsTheWebDoes() async throws {
        let engine = LetterEngine(files: Self.files)
        for name in ["kinds", "look-sci-fi", "look-zine", "cover-magazine", "joined"] {
            let page = try fixture(name)
            let answer = await engine.plan(page.letters, aspect: page.aspect, shownWidth: page.shownWidth)
            let drawing = try XCTUnwrap(answer, name).drawing
            XCTAssertEqual(drawing.commands.count, page.drawing.commands.count, name)
            let (here, web) = (lines(drawing.commands), lines(page.drawing.commands))
            XCTAssertEqual(here.map(\.words), web.map(\.words), name)
            // A thousandth of the page's width is a unit.
            for (one, other) in zip(here, web) {
                XCTAssertEqual(one.size, other.size, accuracy: other.size * 0.01, "\(name): \(one.words)")
                XCTAssertEqual(one.place.x, other.place.x, accuracy: 3, "\(name): \(one.words)")
                XCTAssertEqual(one.place.y, other.place.y, accuracy: 3, "\(name): \(one.words)")
            }
        }
    }

    /// The proof has compared the places in the fixtures with what the balloons cover on the web's own pictures, a turned
    /// one, linked ones and words without a balloon among them.
    func testEveryLinesPlaceIsWhereItsBalloonIsOnTheWeb() async throws {
        let engine = LetterEngine(files: Self.files)
        for name in ["kinds", "look-sci-fi", "look-zine", "joined"] {
            let page = try fixture(name)
            let answer = await engine.plan(page.letters, aspect: page.aspect, shownWidth: page.shownWidth)
            try assertSamePlaces(XCTUnwrap(answer, name).drawing, page.drawing, count: 6, name)
        }
        for (name, count) in [("frames-other-pictures", 6), ("overlays-pictures", 6), ("overlays-shapes", 6),
                              // Its two captions are set in type under the art.
                              ("design-story_under", 4), ("cast-4", 0), ("previously", 0)] {
            let page = try wholePage(name)
            let answer = await engine.page(page.letters, place: Self.room)
            try assertSamePlaces(answer.get().sheet.drawing, page.sheet.drawing, count: count, name)
        }
    }

    private func assertSamePlaces(_ here: LetterDrawing, _ web: LetterDrawing, count: Int, _ name: String) throws {
        XCTAssertEqual(here.lines.count, count, name)
        XCTAssertEqual(here.lines.map(\.id), web.lines.map(\.id), name)
        for (one, other) in zip(here.lines, web.lines) {
            let sides = { (place: NarrationPlace) in [place.x, place.y, place.x + place.width, place.y + place.height] }
            for (side, expected) in zip(sides(one.place), sides(other.place)) {
                XCTAssertEqual(side, expected, accuracy: 0.008, "\(name): \(one.id)")
            }
        }
    }

    /// Arabic has the device's typeface, so its lines may break elsewhere. Its words are the same and run from the right.
    func testWordsInTheDevicesTypefaceAreAllThere() async throws {
        let page = try fixture("words-ar")
        let answer = await LetterEngine(files: Self.files).plan(page.letters, aspect: page.aspect, shownWidth: page.shownWidth)
        let plan = try XCTUnwrap(answer)
        let letters = { (commands: [LetterCommand]) in self.lines(commands).map(\.words).joined().filter { !$0.isWhitespace } }
        XCTAssertEqual(letters(plan.drawing.commands), letters(page.drawing.commands))
        let line = plan.faces.line(LetterText(words: "مرحبا بك", family: "Noto Naskh Arabic", weight: 700, isItalic: false, size: 40, isRightToLeft: true))
        let runs = CTLineGetGlyphRuns(line) as? [CTRun] ?? []
        XCTAssertFalse(runs.isEmpty)
        XCTAssertTrue(runs.allSatisfy { CTRunGetStatus($0).contains(.rightToLeft) })
    }

    func testAPageThatCannotBePlannedHarmsNoOther() async throws {
        let engine = LetterEngine(files: Self.files)
        let good = try fixture("kinds")
        for answer in ["", "{", "[]", "{}", #"{"doc":null}"#, #"{"doc":{"pages":[]}}"#, #"{"doc":{"format":{"lettering":"overlay"},"pages":[{"id":"p1","panels":7}]}}"#] {
            let book = LetterBook(answer: Data(answer.utf8))
            for page in ["p1", LetterSource.cover] {
                let plan = await engine.plan(LetterSource(book: book, page: page, language: "en"), aspect: 0.7, shownWidth: 390)
                XCTAssertTrue(plan?.drawing.commands.isEmpty ?? true, answer)
            }
            let plan = await engine.plan(good.letters, aspect: good.aspect, shownWidth: good.shownWidth)
            XCTAssertEqual(plan?.drawing.commands.isEmpty, false, answer)
        }
    }

    func testTheEngineStartsAgainAfterItWasLetGo() async throws {
        let engine = LetterEngine(files: Self.files)
        let page = try fixture("kinds")
        let first = await engine.plan(page.letters, aspect: page.aspect, shownWidth: page.shownWidth)
        await engine.letGo()
        let second = await engine.plan(page.letters, aspect: page.aspect, shownWidth: page.shownWidth)
        XCTAssertNotNil(first)
        XCTAssertEqual(first?.drawing, second?.drawing)
        let nowhere = await LetterEngine(files: LetterFiles(folder: URL(fileURLWithPath: "/nowhere")))
            .plan(page.letters, aspect: page.aspect, shownWidth: page.shownWidth)
        XCTAssertNil(nowhere)
    }

    // MARK: The typefaces

    func testEveryTypefaceOpensAndHasItsOwnLetters() throws {
        let samples = ["latin": "Hamburg", "latin-ext": "Š", "devanagari": "नमक"]
        let list = try JSONDecoder().decode(LetterFaceList.self, from: Data(contentsOf: Self.files.faceList))
        XCTAssertGreaterThan(list.faces.count, 100)
        let faces = try LetterFaces(Self.files)
        for face in list.faces {
            let words = try XCTUnwrap(samples[face.slice], face.slice)
            let text = { (family: String) in
                LetterText(words: words, family: family, weight: face.weight, isItalic: face.italic, size: 40)
            }
            let font = try XCTUnwrap(font(of: faces.line(text(face.family))), face.family)
            // A typeface that did not open would be one of the device's that stand in for it.
            for other in list.deviceNames(for: face.family) + ["No such typeface"] {
                XCTAssertNotEqual(font, self.font(of: faces.line(text(other))), "\(face.family) \(face.slice)")
            }
        }
    }

    private func font(of line: CTLine) -> String? {
        guard let run = (CTLineGetGlyphRuns(line) as? [CTRun])?.first,
              let font = (CTRunGetAttributes(run) as NSDictionary)[kCTFontAttributeName as String] else { return nil }
        return CTFontCopyPostScriptName(font as! CTFont) as String
    }

    // MARK: The painter

    /// Two ways of smoothing an edge differ by some of the way from paper to ink. More than a quarter of it, on more
    /// than a two-hundredth of the page, is a line or a word in another place. A page without its words is at 0.8 in 100.
    func testThePainterPaintsTheWebsPicture() throws {
        let faces = try LetterFaces(Self.files)
        for name in ["kinds", "look-sci-fi", "look-zine", "cover-magazine"] {
            let saved = try XCTUnwrap(Bundle.module.url(forResource: name, withExtension: "png", subdirectory: "Pictures"))
            let source = try XCTUnwrap(CGImageSourceCreateWithURL(saved as CFURL, nil))
            let web = try Pixels(XCTUnwrap(CGImageSourceCreateImageAtIndex(source, 0, nil)))
            let context = try sheet(width: web.width, height: web.height)
            LetterPainter.paint(try fixture(name).drawing, with: faces, in: context)
            let picture = try XCTUnwrap(context.makeImage())
            let here = try Pixels(picture)
            let attachment = XCTAttachment(data: try file(of: context), uniformTypeIdentifier: "public.png")
            attachment.name = name
            add(attachment)
            var far = 0
            for y in 0..<web.height {
                for x in 0..<web.width where web.at(x, y).isFar(from: here.at(x, y)) { far += 1 }
            }
            XCTAssertLessThan(Double(far) / Double(web.width * web.height), 0.005, name)
        }
    }

    func testAPageIsItsArtWithItsLetters() async throws {
        let engine = LetterEngine(files: Self.files)
        let page = try fixture("kinds")
        let art = try file(of: sheet(width: 800, height: 1_200))
        let phone = LetterPlace(width: 402, height: 874, scale: 3)
        let made = try await LetteredPicture.make(from: art, letters: page.letters, place: phone, engine: engine)
        XCTAssertTrue(made.hasLetters)
        let picture = try XCTUnwrap(made.picture)
        XCTAssertEqual([picture.width, picture.height, made.small.width, made.small.height], [1_206, 1_809, 320, 480])
        let pixels = try Pixels(picture)
        // The caption in the top left corner: its paper, its ink, and the art beside it.
        let first = try XCTUnwrap(lines(page.drawing.commands).first)
        let line = CGPoint(x: first.place.x * 1.206, y: first.place.y * 1.206)
        let around = (Int(line.y) - 20...Int(line.y) + 4).flatMap { y in (Int(line.x) - 60...Int(line.x) + 60).map { pixels.at($0, y) } }
        XCTAssertTrue(around.contains { $0.red > 230 && $0.green > 220 && $0.blue > 170 }, "paper")
        XCTAssertTrue(around.contains { $0.red < 60 && $0.green < 60 && $0.blue < 60 }, "ink")
        XCTAssertFalse(pixels.at(2, 2).isFar(from: Pixels.Colour(red: teal.red, green: teal.green, blue: teal.blue)), "art")
        // Its place holds that line, and goes with the picture.
        let caption = try XCTUnwrap(made.lines.first).place
        XCTAssertTrue((caption.x...caption.x + caption.width).contains(first.place.x / 1_000))
        XCTAssertTrue((caption.y...caption.y + caption.height).contains(first.place.y / 1_500))

        let small = try await LetteredPicture.make(from: art, letters: page.letters, place: phone, onlySmall: true, engine: engine)
        XCTAssertNil(small.picture)
        XCTAssertTrue(small.hasLetters)
        XCTAssertEqual(small.small.height, 480)
        XCTAssertEqual(small.lines, made.lines)
    }

    /// While a page is on its way its small file stands in for it, 480 pixels wide, with the letters where the page has
    /// them: nothing moves when the page comes.
    func testAStandInFromTheSmallFileHasItsLettersWhereThePageHasThem() async throws {
        let engine = LetterEngine(files: Self.files)
        let page = try fixture("kinds")
        let phone = LetterPlace(width: 402, height: 874, scale: 3)
        var pictures: [Pixels] = []
        for (width, height) in [(480, 720), (1_024, 1_536)] {
            let art = try file(of: sheet(width: width, height: height))
            let made = try await LetteredPicture.make(from: art, letters: page.letters, place: phone, onlySmall: true,
                                                      smallPixels: 720, engine: engine)
            XCTAssertTrue(made.hasLetters)
            XCTAssertEqual([made.small.width, made.small.height], [480, 720])
            pictures.append(try Pixels(made.small))
        }
        let (small, own) = (pictures[0], pictures[1])
        let art = Pixels.Colour(red: teal.red, green: teal.green, blue: teal.blue)
        var (far, lettered) = (0, 0)
        for y in 0..<720 {
            for x in 0..<480 {
                if small.at(x, y).isFar(from: own.at(x, y)) { far += 1 }
                if small.at(x, y).isFar(from: art) { lettered += 1 }
            }
        }
        XCTAssertGreaterThan(lettered, 480, "the page has balloons")
        XCTAssertLessThan(Double(far) / (480 * 720), 0.001)
    }

    func testArtWithoutItsLettersSaysSo() async throws {
        let art = try file(of: sheet(width: 80, height: 120))
        let place = LetterPlace(width: 402, height: 874, scale: 3)
        let broken = LetterSource(book: LetterBook(answer: Data("{".utf8)), page: "p1", language: "en")
        let engine = LetterEngine(files: Self.files)
        let made = try await LetteredPicture.make(from: art, letters: broken, place: place, engine: engine)
        XCTAssertFalse(made.hasLetters)
        XCTAssertEqual(made.lines, [])
        XCTAssertEqual(made.picture?.width, 80, "the art as it came")
        do {
            _ = try await LetteredPicture.make(from: Data("no picture".utf8), letters: broken, place: place, engine: engine)
            XCTFail("There is no page without art")
        } catch {}
    }

    // MARK: Whole pages

    private struct WholePage {
        let letters: LetterSource
        let sheet: SheetDrawing

        /// As the reader has it: each picture with an address, which nothing here asks a server for.
        var asRead: PageSheet {
            PageSheet(letters: letters, pictures: sheet.pictures.compactMap { picture in
                URL(string: "https://comics.example/" + picture.name).map { PageSheet.Picture(name: picture.name, url: $0) }
            })
        }
    }

    private static let wholePages = ["frames-other-pictures", "design-story_under", "overlays-pictures", "overlays-shapes", "cast-4",
                                     "previously"]
    /// The room the proof planned them for: a phone's width, and as long as it gets.
    private static let room = LetterPlace(width: 390, height: 1_000_000, scale: 3)

    private func wholePage(_ name: String, change: (String) -> String = { $0 }) throws -> WholePage {
        let file = Self.project.appendingPathComponent("Tests/ComicKitTests/Fixtures/pages-\(name).json")
        let written = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
        let answer = change(try XCTUnwrap(written["answer"] as? String))
        return WholePage(letters: LetterSource(book: LetterBook(answer: Data(answer.utf8)), page: try XCTUnwrap(written["page"] as? String),
                                               language: try XCTUnwrap(written["language"] as? String)),
                         sheet: try SheetDrawing(JSONSerialization.data(withJSONObject: XCTUnwrap(written["drawing"]))))
    }

    /// "pub/…/lamp.webp" is Pictures/picture-lamp.webp here, a quarter of its size.
    private static func pictureFile(_ name: String) throws -> Data {
        let last = try XCTUnwrap(name.split(separator: "/").last)
        return try Data(contentsOf: XCTUnwrap(Bundle.module.url(forResource: "picture-\(last)", withExtension: nil, subdirectory: "Pictures")))
    }

    private static func picture(at url: URL) throws -> Data { try pictureFile(url.lastPathComponent) }

    func testTheEnginePlansAWholePageAsTheWebDoes() async throws {
        let engine = LetterEngine(files: Self.files)
        for name in Self.wholePages {
            let page = try wholePage(name)
            let answer = await engine.page(page.letters, place: Self.room)
            let here = try answer.get().sheet
            XCTAssertEqual(here.pictures, page.sheet.pictures, name)
            XCTAssertEqual(here.drawn, page.sheet.drawn, name)
            XCTAssertEqual(here.panels.map(\.id), page.sheet.panels.map(\.id), name)
            for (one, other) in zip(here.panels, page.sheet.panels) {
                XCTAssertEqual(one.frame.y, other.frame.y, accuracy: 0.003, "\(name): \(one.id)")
                XCTAssertEqual(one.frame.height, other.frame.height, accuracy: 0.003, "\(name): \(one.id)")
            }
            XCTAssertEqual(lines(here.drawing.commands).map(\.words), lines(page.sheet.drawing.commands).map(\.words), name)
        }
    }

    /// A page that scrolls on an iPad on its side is planned for the width it is shown at, though its shape is only known
    /// once it is planned.
    func testAPageThatScrollsIsPlannedForItsOwnWidth() async throws {
        let engine = LetterEngine(files: Self.files)
        let letters = try wholePage("design-story_under").letters
        func sheet(_ place: LetterPlace) async throws -> SheetDrawing { try await engine.page(letters, place: place).get().sheet }
        func onItsSide(_ kind: String) -> LetterPlace {
            LetterPlace(width: 1_180, height: 776, scale: 2,
                        alone: PageRoom(width: 1_180, height: 776, manner: PageManner(kind: kind)))
        }
        let (scrolls, whole) = (try await sheet(onItsSide("webtoon")), try await sheet(onItsSide("comic")))
        let (wide, small) = (try await sheet(LetterPlace(width: PageFit.widest, height: 100_000, scale: 2)),
                             try await sheet(LetterPlace(width: 1_180, height: 776, scale: 2)))
        XCTAssertEqual(scrolls, wide)
        XCTAssertEqual(whole, small)
        XCTAssertNotEqual(scrolls, whole, "the lines of its balloons are finer")
    }

    /// The same measure as for letters. The words of the cast page and of the story so far are in the device's own
    /// typefaces, which the browser that painted the web's picture did not have, so there the rows with words are left out.
    func testThePainterPaintsTheWebsWholePage() throws {
        let faces = try LetterFaces(Self.files)
        for name in Self.wholePages {
            let sheet = try wholePage(name).sheet
            let saved = try XCTUnwrap(Bundle.module.url(forResource: "pages-\(name)", withExtension: "webp", subdirectory: "Pictures"))
            let source = try XCTUnwrap(CGImageSourceCreateWithURL(saved as CFURL, nil))
            let web = try Pixels(XCTUnwrap(CGImageSourceCreateImageAtIndex(source, 0, nil)))
            let context = try self.sheet(width: web.width, height: web.height)
            var missing: [String] = []
            LetterPainter.paint(sheet.drawing, with: faces, in: context) { name in
                let picture = (try? Self.pictureFile(name)).flatMap { CGImageSourceCreateWithData($0 as CFData, nil) }
                    .flatMap { CGImageSourceCreateImageAtIndex($0, 0, nil) }
                if picture == nil { missing.append(name) }
                return picture
            }
            XCTAssertEqual(missing, [], name)
            let here = try Pixels(XCTUnwrap(context.makeImage()))
            let attachment = XCTAttachment(data: try file(of: context), uniformTypeIdentifier: "public.png")
            attachment.name = "pages-\(name)"
            add(attachment)
            let unit = Double(web.width) / sheet.drawing.width
            let words = ["cast-4", "previously"].contains(name) ? lines(sheet.drawing.commands).map {
                Int(($0.place.y - $0.size) * unit)...Int(($0.place.y + $0.size * 0.4) * unit)
            } : []
            var (far, counted) = (0, 0)
            for y in 0..<web.height where !words.contains(where: { $0.contains(y) }) {
                counted += web.width
                for x in 0..<web.width where web.at(x, y).isFar(from: here.at(x, y)) { far += 1 }
            }
            XCTAssertGreaterThan(counted, web.width * web.height / 2, name)
            XCTAssertLessThan(Double(far) / Double(counted), 0.005, name)
        }
    }

    func testAWholePageIsPaintedFromTheFilesOfItsPictures() async throws {
        let engine = LetterEngine(files: Self.files)
        let phone = LetterPlace(width: 402, height: 874, scale: 3)
        let page = try wholePage("frames-other-pictures")
        let made = try await SheetPicture.make(page.asRead, place: phone, engine: engine) { try Self.picture(at: $0) }
        XCTAssertEqual(made.picture.map { [$0.width, $0.height] }, [1_206, 1_809])
        XCTAssertEqual([made.small.width, made.small.height], [320, 480])
        XCTAssertEqual(made.panels.map(\.id), page.sheet.panels.map(\.id))
        XCTAssertEqual(made.lines.map(\.id), page.sheet.drawing.lines.map(\.id))
        let small = try await SheetPicture.make(page.asRead, place: phone, onlySmall: true, smallPixels: 720, engine: engine) {
            try Self.picture(at: $0)
        }
        XCTAssertNil(small.picture)
        XCTAssertEqual([small.small.width, small.small.height], [480, 720])
    }

    /// The words and the frames stay where they are planned for the shape the drawing really has.
    func testAPageTakesTheShapeOfItsDrawingsFile() async throws {
        let engine = LetterEngine(files: Self.files)
        let page = try wholePage("design-story_under")
        let phone = LetterPlace(width: 402, height: 874, scale: 3)
        let wide = try file(of: sheet(width: 900, height: 900))
        let made = try await SheetPicture.make(page.asRead, place: phone, engine: engine) { _ in wide }
        let own = try await SheetPicture.make(page.asRead, place: phone, engine: engine) { try Self.picture(at: $0) }
        let (square, tall) = (try XCTUnwrap(made.picture), try XCTUnwrap(own.picture))
        // 850 of the page's 1000 units across, so 425 fewer down.
        XCTAssertEqual(Double(tall.height) / Double(tall.width) - Double(square.height) / Double(square.width), 0.425, accuracy: 0.01)
    }

    func testAPageThatCannotBeDrawnSaysWhyAndHarmsNoOther() async throws {
        let engine = LetterEngine(files: Self.files)
        let phone = LetterPlace(width: 402, height: 874, scale: 3)
        let sticker = try wholePage("overlays-pictures") { $0.replacingOccurrences(of: #""src":{"path""#, with: #""src":{"lib":{"id":"star"},"path""#) }
        let effect = try wholePage("overlays-shapes") { $0.replacingOccurrences(of: #""kind":"shape""#, with: #""kind":"effect","fx":{"gen":"newer","v":1,"seed":1,"params":{}}"#) }
        for (page, reason) in [(sticker, SheetDrawing.Cannot.sticker), (effect, .effect)] {
            do {
                _ = try await SheetPicture.make(page.asRead, place: phone, engine: engine) { try Self.picture(at: $0) }
                XCTFail("\(reason)")
            } catch { XCTAssertEqual(error as? SheetPicture.Problem, .cannot(reason)) }
        }
        let good = try wholePage("frames-other-pictures")
        struct Offline: Error {}
        do {
            _ = try await SheetPicture.make(good.asRead, place: phone, engine: engine) { url in
                if url.lastPathComponent == "lamp.webp" { throw Offline() }
                return try Self.picture(at: url)
            }
            XCTFail("a page without one of its pictures")
        } catch { XCTAssertTrue(error is Offline) }
        do {
            _ = try await SheetPicture.make(good.asRead, place: phone, engine: engine) { url in
                url.lastPathComponent == "lamp.webp" ? Data("no picture".utf8) : try Self.picture(at: url)
            }
            XCTFail("a page with a file that is no picture")
        } catch {
            guard case .unreadable(let name)? = error as? SheetPicture.Problem else { return XCTFail("\(error)") }
            XCTAssertTrue(name.hasSuffix("lamp.webp"))
        }
        // A picture without an address that could be trusted.
        do {
            _ = try await SheetPicture.make(PageSheet(letters: good.letters, pictures: []), place: phone, engine: engine) {
                try Self.picture(at: $0)
            }
            XCTFail("a page without an address for its pictures")
        } catch { XCTAssertEqual(error as? SheetPicture.Problem, .cannot(.picture)) }
        let made = try await SheetPicture.make(good.asRead, place: phone, engine: engine) { try Self.picture(at: $0) }
        XCTAssertNotNil(made.picture)
    }

    // MARK: Pictures

    /// A page of one colour, the one under the web's pictures.
    private func sheet(width: Int, height: Int) throws -> CGContext {
        let context = try XCTUnwrap(CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                                              space: XCTUnwrap(CGColorSpace(name: CGColorSpace.sRGB)),
                                              bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue))
        context.setFillColor(CGColor(srgbRed: CGFloat(teal.red) / 255, green: CGFloat(teal.green) / 255,
                                     blue: CGFloat(teal.blue) / 255, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: width, height: height))
        return context
    }

    private func file(of context: CGContext) throws -> Data {
        let data = NSMutableData()
        let file = try XCTUnwrap(CGImageDestinationCreateWithData(data, "public.png" as CFString, 1, nil))
        CGImageDestinationAddImage(file, try XCTUnwrap(context.makeImage()), nil)
        XCTAssertTrue(CGImageDestinationFinalize(file))
        return data as Data
    }
}

/// A picture's own numbers, in whichever colours it says it is.
private struct Pixels {
    struct Colour {
        let red, green, blue: Int

        func isFar(from other: Colour) -> Bool {
            max(abs(red - other.red), abs(green - other.green), abs(blue - other.blue)) > 64
        }
    }

    let width, height: Int
    private let bytes: [UInt8]

    init(_ picture: CGImage) throws {
        let (width, height) = (picture.width, picture.height)
        var bytes = [UInt8](repeating: 0, count: width * height * 4)
        let space = try XCTUnwrap(picture.colorSpace ?? CGColorSpace(name: CGColorSpace.sRGB))
        try bytes.withUnsafeMutableBytes { memory in
            let context = try XCTUnwrap(CGContext(data: memory.baseAddress, width: width, height: height, bitsPerComponent: 8,
                                                  bytesPerRow: width * 4, space: space,
                                                  bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue))
            context.draw(picture, in: CGRect(x: 0, y: 0, width: width, height: height))
        }
        self.width = width
        self.height = height
        self.bytes = bytes
    }

    /// Counted from the top left.
    func at(_ x: Int, _ y: Int) -> Colour {
        let start = (y * width + x) * 4
        return Colour(red: Int(bytes[start]), green: Int(bytes[start + 1]), blue: Int(bytes[start + 2]))
    }
}
