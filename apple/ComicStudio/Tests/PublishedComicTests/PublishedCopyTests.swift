import XCTest
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
@testable import PublishedComicContract
@testable import ComicKit

/// What the server's answer means for a comic kept on the device, and what is written down of it.
final class PublishedCopyTests: XCTestCase {
    private let address = "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP"
    private let key = "pub/K1234567890abcdefghijk/"
    private var storage: String { ComicCatalogAPI.origin.absoluteString + "/storage/v1/object/public/comic-assets/" }

    private func link(_ suffix: String = "") throws -> PublishedComicLink {
        try XCTUnwrap(PublishedComicLink(address + suffix))
    }

    /// The bilingual fixture as a comic in the Library, with a recorded line on each of its first two pages.
    private func answer(_ change: (inout [String: Any]) -> Void = { _ in }) throws -> Data {
        let file = try XCTUnwrap(Bundle.module.url(forResource: "bilingual-book", withExtension: "json"))
        var root = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
        edit(&root, "publication") { $0["visibility"] = "public" }
        let clips = ["ln_go": "audio-0123456789ab.wav", "title": "audio-1123456789ab.wav"]
        edit(&root, "doc") { doc in
            doc["castAudio"] = ["editions": ["en": clips.mapValues { ["path": key + $0, "ms": 900] }]]
        }
        edit(&root, "urls") { urls in
            for clip in clips.values { urls[key + clip] = storage + key + clip }
        }
        change(&root)
        return try JSONSerialization.data(withJSONObject: root)
    }

    private func edit(_ root: inout [String: Any], _ name: String, _ change: (inout [String: Any]) -> Void) {
        var part = root[name] as? [String: Any] ?? [:]
        change(&part)
        root[name] = part
    }

    private func withhold(page index: Int, in root: inout [String: Any]) {
        edit(&root, "doc") { doc in
            guard var pages = doc["pages"] as? [[String: Any]], var render = pages[index]["render"] as? [String: Any]
            else { return }
            render["withheld"] = "safety"
            pages[index]["render"] = render
            doc["pages"] = pages
        }
    }

    private func read(_ status: Int, _ data: Data, type: String = "application/json",
                      link: PublishedComicLink) throws -> PublishedAnswer {
        let response = try XCTUnwrap(HTTPURLResponse(url: link.endpoint, statusCode: status, httpVersion: nil,
                                                     headerFields: ["Content-Type": type]))
        return PublishedComicClient.answer(data, response: response, for: link)
    }

    private func problem(_ answer: PublishedAnswer) -> PublishedComicError? {
        guard case .failure(let error) = answer.book else { return nil }
        return error as? PublishedComicError
    }

    /// Gives the pages frames that show the comic's other pictures, each named by its page and its panel.
    private func frame(_ pictures: [(page: Int, panel: Int, name: String)], in root: inout [String: Any]) {
        edit(&root, "urls") { urls in
            for picture in pictures { urls[key + picture.name] = storage + key + picture.name }
        }
        edit(&root, "doc") { doc in
            guard var pages = doc["pages"] as? [[String: Any]] else { return }
            for picture in pictures {
                pages[picture.page]["artMode"] = "panels"
                guard var panels = pages[picture.page]["panels"] as? [[String: Any]] else { return }
                panels[picture.panel]["frame"] = ["box": ["x": 0.1, "y": 0.1, "w": 0.4, "h": 0.4],
                                                  "src": ["path": key + picture.name]] as [String: Any]
                pages[picture.page]["panels"] = panels
            }
            doc["pages"] = pages
        }
    }

    func testOnlyAPageOfTheWebsLayoutNeedsAConnection() throws {
        XCTAssertFalse(try XCTUnwrap(read(200, answer(), link: link()).copy).lettersOnline)
        let framed = try answer { self.frame([(0, 0, "take-2.webp")], in: &$0) }
        XCTAssertFalse(try XCTUnwrap(read(200, framed, link: link()).copy).lettersOnline)
        let moving = try answer { root in
            self.edit(&root, "doc") { doc in
                guard var pages = doc["pages"] as? [[String: Any]] else { return }
                pages[0]["motion"] = ["id": "m"]
                doc["pages"] = pages
            }
        }
        XCTAssertTrue(try XCTUnwrap(read(200, moving, link: link()).copy).lettersOnline)
    }

    func testAComicInFramesIsKeptWithEveryPictureItShows() throws {
        let data = try answer { self.frame([(0, 0, "take-2.webp"), (1, 0, "take-2.webp")], in: &$0) }
        let copy = try XCTUnwrap(read(200, data, link: link()).copy)
        XCTAssertEqual(copy.files.map(\.lastPathComponent).filter { !$0.hasSuffix(".wav") },
                       ["cover-0123456789ab.webp", "page-0123456789ab.webp", "take-2.webp"],
                       "the second page's one frame has its own picture, so its drawing is not shown")
        let names = { (files: [String]) in files.map { "K1234567890abcdefghijk_" + $0 } }
        XCTAssertEqual(copy.pageFiles, [names(["page-0123456789ab.webp", "take-2.webp"]), names(["take-2.webp"])])
    }

    func testTheCastsPicturesAreKeptAndItsPageIsNotCounted() throws {
        let data = try answer { root in
            self.edit(&root, "urls") { $0[self.key + "cast-maya.webp"] = self.storage + self.key + "cast-maya.webp" }
            self.edit(&root, "doc") { doc in
                let asset: [String: Any] = ["path": self.key + "cast-maya.webp", "source": "generated", "at": 0, "w": 600, "h": 800]
                doc["book"] = ["castPage": true]
                doc["cast"] = [["id": "c_1", "name": "Maya", "tier": "lead", "sheet": ["status": "ready", "history": [], "asset": asset]]]
            }
        }
        let answer = try read(200, data, link: link())
        let copy = try XCTUnwrap(answer.copy)
        XCTAssertEqual(copy.files.map(\.lastPathComponent).filter { !$0.hasSuffix(".wav") },
                       ["cover-0123456789ab.webp", "cast-maya.webp", "page-0123456789ab.webp", "p2-0123456789ab.webp"])
        var shelf = OfflineShelf()
        _ = shelf.take(copy, now: Date(timeIntervalSince1970: 0))
        let names = copy.files.compactMap(OfflineFile.name(of:)), cast = try XCTUnwrap(names.first { $0.contains("cast-maya") })
        for name in names where name != cast { shelf.stored(name, bytes: 1_000_000, of: copy.slug) }
        var kept = try XCTUnwrap(shelf[copy.slug])
        XCTAssertEqual([kept.pageCount, kept.keptPageCount], [2, 2], "as many as the comic's card and the reader say")
        XCTAssertEqual(try answer.book.get().preview.pageCount, 2)
        XCTAssertTrue(OfflineWords.facts(of: kept, state: .notKept).hasSuffix(" · 2 pages"))
        XCTAssertFalse(kept.isWhole, "it is not kept offline before the cast's picture is here")
        shelf.stored(cast, bytes: 1_000_000, of: copy.slug)
        kept = try XCTUnwrap(shelf[copy.slug])
        XCTAssertEqual([kept.pageCount, kept.keptPageCount], [2, 2])
        XCTAssertTrue(kept.isWhole)
    }

    func testAPictureOfAWithheldPageStaysWhereAShownPageHasItToo() throws {
        let data = try answer {
            self.frame([(0, 0, "take-2.webp"), (0, 1, "take-3.webp"), (1, 0, "take-2.webp")], in: &$0)
            self.withhold(page: 0, in: &$0)
        }
        let copy = try XCTUnwrap(read(200, data, link: link()).copy)
        XCTAssertEqual(copy.files.map(\.lastPathComponent).filter { !$0.hasSuffix(".wav") },
                       ["cover-0123456789ab.webp", "take-2.webp"])
        let text = String(decoding: copy.data, as: UTF8.self)
        XCTAssertFalse(text.contains("take-3.webp"))
        XCTAssertFalse(text.contains("page-0123456789ab.webp"))
        XCTAssertEqual(try PublishedBook(data: copy.data, for: link()).pages(in: "en").last?.files.map(\.lastPathComponent),
                       ["take-2.webp"])
    }

    func testAComicInTheLibraryIsKeptWithItsPicturesInReadingOrder() throws {
        let data = try answer()
        let answer = try read(200, data, link: link("?p=2&lang=hi"))
        XCTAssertEqual(answer.verdict, .listed)
        let copy = try XCTUnwrap(answer.copy)
        XCTAssertEqual(copy.slug, "Ab3dEf6hIj9kLm2nP")
        XCTAssertEqual(copy.rating, "PG")
        XCTAssertEqual(copy.data, data)
        let names = copy.files.map(\.lastPathComponent)
        XCTAssertEqual(Array(names.prefix(3)), ["cover-0123456789ab.webp", "page-0123456789ab.webp",
                                                "p2-0123456789ab.webp"])
        XCTAssertEqual(Array(names.suffix(2)), ["audio-0123456789ab.wav", "audio-1123456789ab.wav"])
        XCTAssertNoThrow(try PublishedBook(data: copy.data, for: link("?p=1&lang=en")))
        // The Library's card has the cover's smaller copy, and finds the kept one by it.
        let card = try XCTUnwrap(URL(string: storage + key + "cover-0123456789ab-w480.webp"))
        XCTAssertEqual(OfflineFile.fullSize(of: card), copy.files.first)
    }

    func testAComicOutsideTheLibraryIsReadButNotKept() throws {
        let unlisted = try read(200, answer { self.edit(&$0, "publication") { $0["visibility"] = "unlisted" } },
                                link: link())
        XCTAssertEqual(unlisted.verdict, .unlisted)
        XCTAssertNil(unlisted.copy)
        XCTAssertNoThrow(try unlisted.book.get())
        // Inside another site's page it leaves nothing behind either.
        let embedded = try read(200, answer(), link: link("/embed"))
        XCTAssertEqual(embedded.verdict, .listed)
        XCTAssertNil(embedded.copy)
        XCTAssertNoThrow(try embedded.book.get())
    }

    func testGoneAndUnclearAnswers() throws {
        let refusal = Data(#"{"error":{"message":"Not found","code":"NOT_FOUND"}}"#.utf8)
        let gone = try read(404, refusal, link: link())
        XCTAssertEqual(gone.verdict, .gone)
        XCTAssertEqual(problem(gone), .inactive)
        XCTAssertEqual(PublishedComicError.inactive.errorDescription, "This comic isn’t available any more.")

        // The reader still says what it always said, but the copy stays.
        let page = try read(404, Data("<html>".utf8), type: "text/html", link: link())
        XCTAssertEqual(page.verdict, .unknown)
        XCTAssertEqual(problem(page), .inactive)
        for (status, expected) in [(403, PublishedComicError.denied), (429, .rateLimited),
                                   (503, .temporarilyUnavailable)] {
            let answer = try read(status, refusal, link: link())
            XCTAssertEqual(answer.verdict, .unknown)
            XCTAssertEqual(problem(answer), expected)
        }
        XCTAssertEqual(PublishedAnswer(failure: URLError(.timedOut)).verdict, .unknown)

        let rated = try read(200, answer { self.edit(&$0, "publication") { $0["rating"] = "R" } }, link: link())
        XCTAssertEqual(rated.verdict, .gone)
        XCTAssertEqual(problem(rated), .inactive)
        let scheduled = try read(200, answer { root in
            root["teaser"] = true
            root["doc"] = nil
            root["urls"] = nil
        }, link: link())
        XCTAssertEqual(scheduled.verdict, .gone)
        // Published, but nothing this version can read: not a reason to remove what it could.
        let newer = try read(200, answer { $0["doc"] = ["pages": "later"] }, link: link())
        XCTAssertEqual(newer.verdict, .listed)
        XCTAssertNil(newer.copy)
        XCTAssertEqual(problem(newer), .unavailable)
    }

    func testNothingOfAWithheldPageIsKept() throws {
        let data = try answer { self.withhold(page: 0, in: &$0) }
        let answer = try read(200, data, link: link())
        let copy = try XCTUnwrap(answer.copy)
        let text = String(decoding: copy.data, as: UTF8.self)
        for trace in ["page-0123456789ab.webp", "ln_go", "audio-0123456789ab.wav", "KRAK", "spice market"] {
            XCTAssertTrue(String(decoding: data, as: UTF8.self).contains(trace), trace)
            XCTAssertFalse(text.contains(trace), trace)
        }
        XCTAssertEqual(copy.files.map(\.lastPathComponent),
                       ["cover-0123456789ab.webp", "p2-0123456789ab.webp", "audio-1123456789ab.wav"])
        // It opens as online: the page keeps its place and says that it is withheld.
        let online = try answer.book.get()
        let kept = try PublishedBook(data: copy.data, for: link())
        XCTAssertEqual(kept.pages(in: "en").map(\.number), online.pages(in: "en").map(\.number))
        XCTAssertEqual(kept.pages(in: "en").map(\.isWithheld), [false, true, false])
        XCTAssertEqual(kept.pages(in: "hi").last?.transcript, online.pages(in: "hi").last?.transcript)
    }

    func testAWithheldCoverKeepsOnlyTheBooksName() throws {
        let data = try answer { root in
            self.edit(&root, "doc") { doc in
                self.edit(&doc, "cover") { cover in
                    self.edit(&cover, "render") { $0["withheld"] = "safety" }
                }
            }
        }
        let copy = try XCTUnwrap(read(200, data, link: link()).copy)
        XCTAssertFalse(copy.files.map(\.lastPathComponent).contains { $0.hasPrefix("cover") || $0.hasPrefix("audio-1") })
        XCTAssertFalse(String(decoding: copy.data, as: UTF8.self).contains("cyclist"))
        let kept = try PublishedBook(data: copy.data, for: link())
        XCTAssertEqual(kept.title(in: "en"), "Spice Run")
        XCTAssertTrue(try XCTUnwrap(kept.pages(in: "en").first).isWithheld)
    }

    func testASizeIsOnlyWhatTheStorageSays() throws {
        let url = try XCTUnwrap(URL(string: storage + key + "page-0123456789ab.webp"))
        func size(_ fields: [String: String], status: Int = 200, at answered: URL? = nil) throws -> Int? {
            PublishedComicClient.size(in: try XCTUnwrap(HTTPURLResponse(url: answered ?? url, statusCode: status,
                                                                        httpVersion: nil, headerFields: fields)), at: url)
        }
        XCTAssertEqual(try size(["Content-Length": "120000"]), 120_000)
        XCTAssertNil(try size([:]))
        XCTAssertNil(try size(["Content-Length": "0"]))
        XCTAssertNil(try size(["Content-Length": "many"]))
        XCTAssertNil(try size(["Content-Length": "900", "Content-Encoding": "gzip"]))
        XCTAssertNil(try size(["Content-Length": "900"], status: 404))
        XCTAssertNil(try size(["Content-Length": "900"], at: URL(string: "https://example.com/")))
    }
}
