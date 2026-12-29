import XCTest
@testable import ComicKit

/// Which typeface draws which character. Read from the list the app ships.
final class LetterFaceListTests: XCTestCase {
    private static let shipped = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        .appendingPathComponent("../../ComicStudio/Lettering").standardizedFileURL

    private func list() throws -> LetterFaceList {
        try JSONDecoder().decode(LetterFaceList.self,
                                 from: Data(contentsOf: Self.shipped.appendingPathComponent("LetterFaces.json")))
    }

    private func files(_ text: String, _ family: String, _ weight: Int = 400, italic: Bool = false) throws -> [String] {
        try list().runs(of: text, family: family, weight: weight, italic: italic).map { "\($0.text)|\($0.face?.file ?? "device")" }
    }

    func testPlainWordsNeedOneFile() throws {
        XCTAssertEqual(try files("Row for the light!", "DSL Bangers"), ["Row for the light!|bangers-latin-400-normal.ttf"])
        XCTAssertEqual(try files("", "DSL Bangers"), [])
        XCTAssertEqual(try files("", "Noto Sans JP"), [])
    }

    func testAWordCrossesFilesLikeInABrowser() throws {
        XCTAssertEqual(try files("Łódź", "DSL Bangers"), [
            "Ł|bangers-latin-ext-400-normal.ttf", "ód|bangers-latin-400-normal.ttf", "ź|bangers-latin-ext-400-normal.ttf"
        ])
        // This one has no more than plain Latin: the device writes the rest.
        XCTAssertEqual(try files("Łe", "DSL Comic Neue"), ["Ł|device", "e|comic-neue-latin-400-normal.ttf"])
        XCTAssertEqual(try files("Go 🚣‍♀️", "DSL Bangers"), ["Go |bangers-latin-400-normal.ttf", "🚣‍♀️|device"])
    }

    func testALetterKeepsItsAccent() throws {
        XCTAssertEqual(try files("e\u{301}x", "DSL Bangers"), ["e\u{301}x|bangers-latin-400-normal.ttf"])
        XCTAssertEqual(try files("नि", "DSL Kalam"), ["नि|kalam-devanagari-400-normal.ttf"])
    }

    func testTheNearestWeightAndTheSlantWhereThereIsOne() throws {
        XCTAssertEqual(try files("a", "DSL Comic Neue", 700), ["a|comic-neue-latin-700-normal.ttf"])
        XCTAssertEqual(try files("a", "DSL Comic Neue", 300, italic: true), ["a|comic-neue-latin-400-italic.ttf"])
        XCTAssertEqual(try files("a", "DSL Comic Neue", 900), ["a|comic-neue-latin-700-normal.ttf"])
        XCTAssertEqual(try files("a", "DSL Bangers", 700, italic: true), ["a|bangers-latin-400-normal.ttf"])
    }

    func testOtherScriptsComeFromTheDevice() throws {
        XCTAssertEqual(try files("こんにちは", "Noto Sans JP", 700), ["こんにちは|device"])
        XCTAssertEqual(LetterFaceList.language(ofFamily: "Noto Sans JP"), "ja")
        XCTAssertNil(LetterFaceList.language(ofFamily: "DSL Bangers"))
        XCTAssertEqual(try list().deviceNames(for: "Noto Nastaliq Urdu"), ["Noto Nastaliq Urdu"])
        XCTAssertEqual(try list().deviceNames(for: "DSL Comic Neue"), ["Comic Sans MS", "Chalkboard SE"])
        XCTAssertEqual(try list().deviceNames(for: "DSL Andika"), [])
    }

    /// Every file lies where the list says, starts where a file in an archive starts, and its typeface has its credit.
    func testTheListTheArchiveAndTheCreditsBelongTogether() throws {
        let archive = try Data(contentsOf: Self.shipped.appendingPathComponent("LetterFaces.zip"))
        let credits = try JSONDecoder().decode(LetterCredits.self,
                                               from: Data(contentsOf: Self.shipped.appendingPathComponent("LetterCredits.json")))
        let faces = try list().faces
        XCTAssertEqual(faces.count, Set(faces.map(\.file)).count)
        for face in faces {
            XCTAssertTrue(face.at > 0 && face.size > 0 && face.at + face.size <= archive.count && face.full < 1_000_000, face.file)
            let name = Data(face.file.utf8)
            XCTAssertEqual(archive[(face.at - name.count)..<face.at], name)
        }
        let licences = Set(credits.licences.map(\.id))
        XCTAssertEqual(Set(faces.map(\.family)), Set(credits.typefaces.map { "DSL " + $0.name }))
        XCTAssertTrue(credits.typefaces.allSatisfy { licences.contains($0.licence) && $0.copyright.contains("Copyright") })
        XCTAssertTrue(credits.licences.allSatisfy { $0.text.count > 3_000 })
    }
}
