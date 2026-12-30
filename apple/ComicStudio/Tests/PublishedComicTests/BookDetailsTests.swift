import ComicKit
import Foundation
import XCTest
@testable import PublishedComicContract

/// What a comic says of itself besides its pages: its kind, credits, cast, voice, series and chapters.
///
/// Both fixtures are the web's own answers for one invented comic. `series-issue` went through buildSnapshot and
/// publicComic.ts, with the pointer sets/refresh.ts writes. `own-reading` went through ownReading.ts, and its author has
/// Read to me off.
final class BookDetailsTests: XCTestCase {
    private func answer(_ name: String, _ change: (inout [String: Any]) -> Void = { _ in }) throws -> Data {
        let file = try XCTUnwrap(Bundle.module.url(forResource: name, withExtension: "json"))
        var root = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
        var doc = try XCTUnwrap(root["doc"] as? [String: Any])
        change(&doc)
        root["doc"] = doc
        return try JSONSerialization.data(withJSONObject: root)
    }

    private func issue(_ name: String = "series-issue", _ change: (inout [String: Any]) -> Void = { _ in }) throws -> PublishedBook {
        let link = try XCTUnwrap(PublishedComicLink("https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP"))
        return try PublishedBook(data: answer(name, change), for: link)
    }

    private func own(_ change: (inout [String: Any]) -> Void = { _ in }) throws -> PublishedBook {
        try PublishedBook(own: XCTUnwrap(OwnComicManifest(answer: answer("own-reading", change))))
    }

    private func set(_ value: Any, for key: String, in part: String, of doc: inout [String: Any]) {
        var fields = doc[part] as? [String: Any] ?? [:]
        fields[key] = value
        doc[part] = fields
    }

    /// The same change on every page.
    private func setPages(_ value: Any, for key: String, of doc: inout [String: Any]) {
        doc["pages"] = (doc["pages"] as? [[String: Any]])?.map { $0.merging([key: value]) { $1 } }
    }

    func testAnIssueSaysWhatItIs() throws {
        let book = try issue()
        XCTAssertEqual(book.kind, "storybook")
        XCTAssertEqual(book.credits, "Words and pictures by the Rao family")
        XCTAssertEqual(book.leads, ["Bo", "Mira", "Tara"], "In the document's order, without the crowd.")
        XCTAssertTrue(book.opensReadAloud, "A picture book whose author chose nothing.")
        XCTAssertEqual(book.series?.slug, "Mp4SeriesPage0001")
        XCTAssertEqual(book.series?.title, "Moon Pirates")
        XCTAssertEqual([book.series?.n, book.series?.count], [2, 4])
        let pages = book.pages(in: "en")
        XCTAssertEqual(pages.map(\.number), [0, 1, 2, 3])
        XCTAssertEqual(pages.map(\.chapter), [nil, "The harbour", nil, "Out at sea"])
    }

    func testAComicOfOnesOwnSaysTheSameButHasNoSeriesPage() throws {
        let book = try own()
        XCTAssertEqual(book.kind, "storybook")
        XCTAssertEqual(book.credits, "Words and pictures by the Rao family")
        XCTAssertEqual(book.leads, ["Bo", "Mira", "Tara"])
        XCTAssertFalse(book.opensReadAloud, "The author's choice comes before the kind.")
        XCTAssertNil(book.series)
        XCTAssertEqual(book.pages(in: "en").map(\.chapter), [nil, "The harbour", nil, "Out at sea"])
    }

    func testAComicFromBeforeAnyOfThisOpensAsItDid() throws {
        let book = try issue("legacy-book")
        XCTAssertEqual(book.kind, "comic")
        XCTAssertNil(book.credits)
        XCTAssertEqual(book.leads, ["Maya"])
        XCTAssertFalse(book.opensReadAloud)
        XCTAssertNil(book.series)
        XCTAssertEqual(book.pages(in: "en").map(\.chapter), [nil, nil, nil])
        XCTAssertNil(try issue("bilingual-book").kind)
    }

    /// The web's readAloudOf.
    func testReadToMeIsReadyByTheAuthorsChoiceElseByTheKind() throws {
        for (choice, kind, isReady) in [(true, "comic", true), (false, "storybook", false), (nil, "storybook", true),
                                        (nil, "webtoon", false), ("yes", "storybook", true), (1, "comic", false),
                                        (NSNull(), "storybook", true)] as [(Any?, String, Bool)] {
            let book = try issue { doc in
                if let choice { self.set(choice, for: "readAloud", in: "reader", of: &doc) }
                self.set(kind, for: "kind", in: "format", of: &doc)
            }
            XCTAssertEqual(book.opensReadAloud, isReady, "\(String(describing: choice)), \(kind)")
        }
    }

    func testCreditsAreOneLine() throws {
        for (words, line) in [("  By Asha\n and  Dev ", "By Asha and Dev"), (" \n ", nil), ("", nil),
                              (String(repeating: "a", count: 200), String(repeating: "a", count: 140))] as [(String, String?)] {
            XCTAssertEqual(try issue { self.set(words, for: "credits", in: "reader", of: &$0) }.credits, line)
        }
    }

    func testTheLeadsAreTheFirstSixWithANameAndAPart() throws {
        func leads(_ cast: [[String: Any]]) throws -> [String] {
            try issue { doc in
                doc["cast"] = cast.enumerated().map { place, one in one.merging(["id": "c_\(place)"]) { first, _ in first } }
            }.leads
        }
        XCTAssertEqual(try leads([]), [])
        XCTAssertEqual(try leads([["name": "Crowd", "tier": "extra"]]), [])
        XCTAssertEqual(try leads([["name": " ", "tier": "lead"], ["name": "Mira ", "tier": "lead"]]), ["Mira"])
        XCTAssertEqual(try leads((1...8).map { ["name": "N\($0)", "tier": $0 == 2 ? "extra" : "lead"] }),
                       ["N1", "N3", "N4", "N5", "N6", "N7"])
        // Without a tier somebody is in the supporting cast, as in the web's own reading of a document.
        XCTAssertEqual(try leads([["name": "Bo"], ["name": "Tara", "tier": 7]]), ["Bo", "Tara"])
        XCTAssertEqual(try issue { $0["cast"] = nil }.leads, [])
    }

    /// The rules of readPublicPointer.
    func testAPointerIsReadAsTheWebReadsIt() throws {
        let whole: [String: Any] = ["slug": "Mp4SeriesPage0001", "title": "Moon Pirates", "n": 2, "count": 4]
        func series(_ change: [String: Any]) throws -> PublishedSeriesPointer? {
            try issue { $0["issueOf"] = whole.merging(change) { $1 } }.series
        }
        for change in [["slug": "short"], ["slug": "Mp4SeriesPage0001\n"], ["slug": "Mp4SeriesPage-001"], ["slug": 7],
                       ["slug": NSNull()], ["n": 0], ["n": 101], ["n": 1.5], ["n": "2"]] as [[String: Any]] {
            XCTAssertNil(try series(change), "\(change)")
        }
        for count in [1, 0, 101, "4", NSNull()] as [Any] {
            XCTAssertEqual(try series(["count": count])?.count, 2, "Never fewer than the issue's own number: \(count)")
        }
        XCTAssertEqual(try series(["title": " Moon \n Pirates "])?.title, "Moon Pirates")
        for title in ["", 7, NSNull()] as [Any] { XCTAssertEqual(try series(["title": title])?.title, "Series") }
        XCTAssertNil(try issue { $0["issueOf"] = nil }.series)
    }

    /// The transcript and the page name a chapter in the same words.
    func testAChapterIsNamedAsInTheTranscript() throws {
        let book = try issue { doc in
            var pages = doc["pages"] as? [[String: Any]] ?? []
            for (page, title) in zip(pages.indices, ["  The harbour\n", " ", "Out at sea"]) { pages[page]["chapterTitle"] = title }
            doc["pages"] = pages
        }
        let pages = book.pages(in: "en")
        XCTAssertEqual(pages.map(\.chapter), [nil, "The harbour", nil, "Out at sea"])
        for page in pages {
            let lines = page.script.panels.flatMap(\.lines).filter { $0.kind == .chapter }
            XCTAssertEqual(lines.map(\.text), [page.chapter].compactMap { $0 })
            XCTAssertEqual(page.chapter.map(page.transcript.hasPrefix) ?? true, true)
        }
    }

    /// A value that is not what it should be is not there. The comic opens with all its pages.
    func testAWrongTypeNeverKeepsAComicFromOpening() throws {
        typealias Doc = [String: Any]
        let common: [Any] = [7, ["x"], ["x": 1], NSNull()]
        let cases: [(name: String, values: [Any], change: (inout Doc, Any) -> Void, isWithout: (PublishedBook) -> Bool)] = [
            ("reader", common + ["x", true], { $0["reader"] = $1 }, { $0.credits == nil && $0.storedTurn == nil }),
            ("credits", common + [true], { self.set($1, for: "credits", in: "reader", of: &$0) },
             { $0.credits == nil && $0.storedTurn == "paper" }),
            ("readAloud", common + ["x"], { self.set($1, for: "readAloud", in: "reader", of: &$0) },
             { $0.opensReadAloud && $0.credits != nil }),
            ("kind", common + [true], { self.set($1, for: "kind", in: "format", of: &$0) },
             { $0.kind == nil && $0.defaultLanguage == "en" }),
            ("issueOf", common + ["x", true], { $0["issueOf"] = $1 }, { $0.series == nil }),
            ("chapterTitle", common + [true], { self.setPages($1, for: "chapterTitle", of: &$0) },
             { $0.pages(in: "en").allSatisfy { $0.chapter == nil } }),
            ("tier", common + [true], { doc, value in
                doc["cast"] = (doc["cast"] as? [Doc])?.map { $0.merging(["tier": value]) { $1 } }
            }, { $0.leads == ["Bo", "Harbour crowd", "Mira", "Tara"] })
        ]
        for (name, values, change, isWithout) in cases {
            for value in values {
                for book in [try issue { change(&$0, value) }, try own { change(&$0, value) }] {
                    let about = "\(name): \(value), \(book.own == nil ? "published" : "own")"
                    XCTAssertEqual(book.pages(in: "en").map(\.number), [0, 1, 2, 3], about)
                    XCTAssertTrue(isWithout(book), about)
                }
            }
        }
    }
}
