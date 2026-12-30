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
        for name in ["kinds", "look-sci-fi", "look-zine", "cover-magazine"] {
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

        let small = try await LetteredPicture.make(from: art, letters: page.letters, place: phone, onlySmall: true, engine: engine)
        XCTAssertNil(small.picture)
        XCTAssertTrue(small.hasLetters)
        XCTAssertEqual(small.small.height, 480)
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
        XCTAssertEqual(made.picture?.width, 80, "the art as it came")
        do {
            _ = try await LetteredPicture.make(from: Data("no picture".utf8), letters: broken, place: place, engine: engine)
            XCTFail("There is no page without art")
        } catch {}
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
