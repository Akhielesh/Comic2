import ComicKit
import Foundation
import XCTest
@testable import PublishedComicContract

/// The person's own comic: the public document under other names, in whatever state it is in.
final class OwnComicTests: XCTestCase {
    private let key = "own0123456789abcdef012"
    private let signed = ComicCatalogAPI.origin.absoluteString + "/storage/v1/object/sign/comic-assets/"

    private func name(_ file: String) -> String { "pub/\(key)/\(file)" }
    private func address(_ file: String) -> URL { URL(string: "dreamstream-own:///" + name(file))! }

    private func picture(_ file: String) -> [String: Any] {
        ["status": "ready", "history": [] as [Any],
         "asset": ["path": name(file + ".webp"), "source": "generated", "at": 0,
                   "variants": [["path": name(file + "-w480.webp"), "w": 480, "h": 720],
                                ["path": name(file + "-w1080.webp"), "w": 1080, "h": 1620]]] as [String: Any]]
    }

    private var withheld: [String: Any] { ["status": "none", "history": [] as [Any], "withheld": "safety"] }

    private func line(_ id: String, _ text: String, kind: String = "speech") -> [String: Any] {
        ["id": id, "kind": kind, "text": text, "speakerId": "c_mira"]
    }

    private func page(_ number: Int, lines: [[String: Any]]? = nil) -> [String: Any] {
        ["id": "pg_\(number)", "n": number, "summary": "", "render": picture("page-\(number)"),
         "panels": [["id": "pn_\(number)", "lines": lines ?? [line("ln_\(number)", "Line \(number)")]] as [String: Any]]]
    }

    /// A comic with pages 1, 2 and 5 of six, a Hindi draft, and a cast that has read the English words.
    private func answer(version: String = "0011223344556677", round: Int = 1, webOnly: Bool = false, planned: Int = 6,
                        without missing: [String] = [],
                        _ edit: (inout [String: Any]) -> Void = { _ in }) throws -> OwnComicManifest {
        var doc: [String: Any] = [
            "id": "publication", "brief": ["title": "Paper Boat", "logline": "A boat of paper."],
            "format": ["kind": "comic", "language": "en", "lettering": "overlay", "pageAspect": "2:3"],
            "cast": [["id": "c_mira", "name": "Mira"]],
            "cover": ["title": "Paper Boat", "tagline": "Hold on.", "render": picture("cover")] as [String: Any],
            "pages": [page(1), page(2), page(5)],
            "i18n": ["editions": ["hi": ["lang": "hi", "lines": ["ln_1": ["text": "पंक्ति", "status": "draft"]]]]],
            "castAudio": ["editions": ["en": ["title": ["path": name("audio-0123456789ab.wav"), "ms": 900],
                                              "ln_1": ["path": name("audio-aaaaaaaaaaaa.wav"), "ms": 1200]]]]
        ]
        edit(&doc)
        var urls: [String: String] = [:]
        for file in ["cover", "page-1", "page-2", "page-5"] {
            for copy in ["", "-w480", "-w1080"] {
                urls[name(file + copy + ".webp")] = signed + file + copy + ".webp?token=round-\(round)"
            }
        }
        for file in missing { urls[name(file)] = nil }
        // As the server counts them: a withheld page has no picture to show.
        let drawn = (doc["pages"] as? [[String: Any]] ?? []).filter { ($0["render"] as? [String: Any])?["asset"] != nil }
        let object: [String: Any] = [
            "v": 1, "version": version, "urls": urls, "linksLastSec": 150, "doc": doc,
            "comic": ["id": "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", "title": "Paper Boat", "description": "A boat of paper.",
                      "aspect": "2:3", "pageCount": planned, "drawnPages": drawn.count, "languages": ["en", "hi"], "defaultLang": "en",
                      "webOnly": webOnly] as [String: Any]
        ]
        return try XCTUnwrap(OwnComicManifest(answer: JSONSerialization.data(withJSONObject: object)))
    }

    private func changePage(_ index: Int, of doc: inout [String: Any], _ change: (inout [String: Any]) -> Void) {
        var pages = doc["pages"] as? [[String: Any]] ?? []
        change(&pages[index])
        doc["pages"] = pages
    }

    func testAPartlyDrawnComicOpensWithoutAnyWebAddress() throws {
        let book = try PublishedBook(own: answer())
        XCTAssertEqual([book.progress?.drawn, book.progress?.planned], [3, 6])
        XCTAssertNil(book.webURL(page: 1, language: "en"))
        XCTAssertNil(book.creator)
        XCTAssertFalse(book.isUnlisted)
        XCTAssertFalse(book.needsWebReader)
        XCTAssertEqual(book.title(in: "en"), "Paper Boat")
        XCTAssertEqual(book.pageShape ?? 0, 2.0 / 3, accuracy: 0.0001)
        XCTAssertEqual(book.languages, ["en", "hi"])
        let pages = book.pages(in: "en")
        XCTAssertEqual(pages.map(\.number), [0, 1, 2, 5], "The studio's numbers stay, with their gaps.")
        XCTAssertEqual(pages.map(\.imageURL), ["cover.webp", "page-1.webp", "page-2.webp", "page-5.webp"].map(address))
        XCTAssertEqual(pages[1].smallImageURL, address("page-1-w480.webp"))
        XCTAssertEqual(pages[1].mediumImageURL, address("page-1-w1080.webp"))
        XCTAssertEqual(book.initialPage(in: pages), 0)
        XCTAssertTrue(pages[1].transcript.contains("Mira says: “Line 1”"))
    }

    func testItOpensAtAPageAndInAnEditionThatIsThere() throws {
        let book = try PublishedBook(own: answer(), page: 5, language: "hi-IN")
        XCTAssertEqual(book.selectedLanguage, "hi", "A draft can be read.")
        let pages = book.pages(in: "hi")
        XCTAssertEqual(book.initialPage(in: pages), 3)
        XCTAssertTrue(pages[1].transcript.contains("पंक्ति"))
        XCTAssertTrue(pages[2].transcript.contains("Line 2"), "What is not translated stays as it is.")
        XCTAssertEqual(try PublishedBook(own: answer(), language: "ta").selectedLanguage, "en")
    }

    func testAPageThatWentLeavesThePersonOnTheOneBefore() throws {
        let book = try PublishedBook(own: answer())
        let pages = book.pages(in: "en")
        XCTAssertEqual([0, 1, 3, 4, 5, 6].map { pages[book.index(atOrBefore: $0, in: pages)].number }, [0, 1, 2, 2, 5, 5])
        let coverless = try PublishedBook(own: answer { $0["cover"] = nil })
        XCTAssertEqual(coverless.index(atOrBefore: 0, in: coverless.pages(in: "en")), 0)
    }

    func testAWithheldPageAndAWithheldCoverKeepTheirPlace() throws {
        let book = try PublishedBook(own: answer(planned: 3) { doc in
            var cover = doc["cover"] as? [String: Any] ?? [:]
            cover["render"] = self.withheld
            doc["cover"] = cover
            self.changePage(1, of: &doc) {
                $0 = ["id": "pg_2", "n": 2, "summary": "", "layout": "", "panels": [] as [Any], "balloons": [] as [Any],
                      "render": self.withheld]
            }
        })
        let pages = book.pages(in: "en")
        XCTAssertEqual(pages.map(\.isWithheld), [true, false, true, false])
        XCTAssertEqual(pages.map { $0.imageURL == nil }, [true, false, true, false])
        XCTAssertTrue(pages[0].transcript.contains("Paper Boat"), "The cover loses only its picture.")
        XCTAssertFalse(book.needsWebReader)
        XCTAssertEqual(book.own?.drawnPages, 2)
        XCTAssertEqual([book.progress?.drawn, book.progress?.planned], [3, 3], "It was drawn, so the comic is whole.")
    }

    func testALinkThatDidNotComeLosesNoPage() throws {
        let manifest = try answer(without: ["page-2.webp", "page-2-w480.webp"])
        let pages = try PublishedBook(own: manifest).pages(in: "en")
        XCTAssertEqual(pages.count, 4)
        // It is still asked for by its name, so Try again can bring it.
        XCTAssertEqual(pages[2].imageURL, address("page-2.webp"))
        XCTAssertEqual(pages[2].smallImageURL, address("page-2-w1080.webp"))
    }

    func testANameOfAnotherKindGivesNoPicture() throws {
        for path in ["pub/1234567890123456789012/page-1.webp", "pub/own9999999999999999999/page-1.webp",
                     "u/somebody/page-1.webp", name("audio-0123456789ab.wav")] {
            let book = try PublishedBook(own: answer { doc in
                self.changePage(0, of: &doc) { $0["render"] = ["status": "ready", "asset": ["path": path]] }
            })
            XCTAssertEqual(book.pages(in: "en").map { $0.imageURL == nil }, [false, true, false, false], path)
        }
    }

    func testPagesWithoutANameOrANumberOfTheirOwnAreRefused() throws {
        for change in [["id": "cover"], ["id": ""], ["id": "pg_2"], ["n": 0], ["n": 501], ["n": 2]] as [[String: Any]] {
            let manifest = try answer { doc in self.changePage(0, of: &doc) { $0.merge(change) { $1 } } }
            XCTAssertThrowsError(try PublishedBook(own: manifest), "\(change)")
        }
        XCTAssertThrowsError(try PublishedBook(own: answer { $0["pages"] = nil }))
        XCTAssertThrowsError(try PublishedBook(own: answer { $0["pages"] = (1...501).map { self.page($0) } }))
        XCTAssertEqual(try PublishedBook(own: answer { $0["pages"] = [] as [Any]; $0["cover"] = nil }).pages(in: "en"), [])
    }

    func testRecordingsAreKnownBeforeTheirLinksCome() throws {
        let book = try PublishedBook(own: answer())
        let english = book.pages(in: "en")
        XCTAssertEqual(english[0].narrationLines.first?.clipURL, address("audio-0123456789ab.wav"))
        XCTAssertEqual(english[1].narrationLines.first?.clipURL, address("audio-aaaaaaaaaaaa.wav"))
        XCTAssertNil(english[2].narrationLines.first?.clipURL)
        XCTAssertTrue(book.pages(in: "hi").flatMap(\.narrationLines).allSatisfy { $0.clipURL == nil })
    }

    func testTheSameVersionIsTheSameBookWhateverItsLinks() throws {
        let first = try PublishedBook(own: answer()).pages(in: "en")
        XCTAssertNotNil(first[1].letters)
        XCTAssertEqual(first, try PublishedBook(own: answer(round: 2)).pages(in: "en"))
        let changed = try PublishedBook(own: answer(version: "ffeeddccbbaa9988")).pages(in: "en")
        XCTAssertNotEqual(first[1].letters, changed[1].letters)
    }

    func testAPageTheAppCannotDrawSendsTheComicToTheWeb() throws {
        func needsWeb(_ edit: (inout [String: Any]) -> Void) throws -> Bool {
            try PublishedBook(own: answer(edit)).needsWebReader
        }
        XCTAssertFalse(try needsWeb { _ in })
        XCTAssertTrue(try PublishedBook(own: answer(webOnly: true)).needsWebReader)
        XCTAssertTrue(try needsWeb { $0["pageDesign"] = ["id": "studio_poster"] })
        XCTAssertTrue(try needsWeb { $0["pageDesign"] = ["id": "editorial"] })
        XCTAssertTrue(try needsWeb { $0["pageDesign"] = ["id": "story_under"] }, "Its pages have speech.")
        XCTAssertFalse(try needsWeb { $0["pageDesign"] = ["id": "classic"] })
        let many = (0..<25).map { line("many_\($0)", "Go") }
        XCTAssertTrue(try needsWeb { doc in self.changePage(0, of: &doc) { $0 = self.page(1, lines: many) } })
        let long = String(repeating: "a", count: 3_001)
        XCTAssertTrue(try needsWeb { doc in self.changePage(2, of: &doc) { $0 = self.page(5, lines: [self.line("x", long)]) } })
        XCTAssertTrue(try needsWeb { doc in
            doc["i18n"] = ["editions": ["hi": ["lang": "hi", "lines": ["ln_1": ["text": long]]]]]
        }, "Every edition counts, not only the first one.")
    }
}
