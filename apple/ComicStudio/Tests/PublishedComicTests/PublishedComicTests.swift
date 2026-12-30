import XCTest
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import ComicKit
@testable import PublishedComicContract

final class PublishedComicTests: XCTestCase {
    // Slug, card, and envelope from dreamstreamcomicstudio/api-proxy/src/publicComic.test.ts.
    let slug = "Ab3dEf6hIj9kLm2nP"
    var canonical: String { "https://comics.dreamstreamstudio.ai/c/\(slug)" }

    func testWebRouteAndPageEditionHandoff() throws {
        let link = try XCTUnwrap(PublishedComicLink(" https://comic.dreamstreamstudio.ai/c/\(slug)/spice-run?p=9999&token=x&lang=zh-Hans#extra "))
        XCTAssertEqual(link.url.absoluteString, "\(canonical)/spice-run?p=500&lang=zh-Hans")
        XCTAssertEqual(link.endpoint.absoluteString, "https://comics.dreamstreamstudio.ai/api/comic/public/s/\(slug)")
        XCTAssertEqual(PublishedComicLink("\(canonical)/embed/?p=0&lang=en")?.url.absoluteString, "\(canonical)/embed/?p=0&lang=en")
        XCTAssertEqual(PublishedComicLink("\(canonical)?p=1e3&lang=invalid")?.url.absoluteString, canonical)
    }

    /// The form and the links from outside go by `IncomingLink`, and what it calls a comic has to open.
    func testTheAppSortsAComicsLinkAsTheReaderReadsIt() {
        let long = canonical + "?x="
        for address in [
            canonical, canonical + "/", canonical + "/embed", canonical + "/spice-run/?p=2&lang=hi#extra",
            " https://WWW.dreamstreamstudio.ai/c/\(slug)\n", "HTTPS://dreamstreamstudio.ai:443/c/\(slug)",
            "https://comic.dreamstreamstudio.ai/c/\(slug)", "https://comics.dreamstreamstudio.ai./c/\(slug)",
            "https://evil.test/c/\(slug)", "http://comics.dreamstreamstudio.ai/c/\(slug)",
            "https://user@comics.dreamstreamstudio.ai/c/\(slug)", "https://comics.dreamstreamstudio.ai:9443/c/\(slug)",
            "https://comics.dreamstreamstudio.ai/c/short", canonical + "x", canonical + "/a/b", canonical + "/Bad",
            canonical + "%2Fembed", canonical + "//", "https://comics.dreamstreamstudio.ai/c/", "", "a comic", slug,
            long + String(repeating: "a", count: 600 - long.count), long + String(repeating: "a", count: 601 - long.count)
        ] {
            XCTAssertEqual(IncomingLink(address: address) == .comic, PublishedComicLink(address) != nil, address)
        }
    }

    func testRejectsForeignHostsCredentialsAndMalformedPaths() {
        for input in [
            "https://evil.test/c/\(slug)", "https://comics.dreamstreamstudio.ai.evil.test/c/\(slug)",
            "http://comics.dreamstreamstudio.ai/c/\(slug)", "https://user@comics.dreamstreamstudio.ai/c/\(slug)",
            "https://comics.dreamstreamstudio.ai:9443/c/\(slug)", "https://comics.dreamstreamstudio.ai/c/short",
            canonical + "x", canonical + "/a/b", canonical + "/Bad", canonical + "%2Fembed"
        ] { XCTAssertNil(PublishedComicLink(input), input) }
    }

    func testNativePreviewDecodesFrozenWebCard() throws {
        let link = try XCTUnwrap(PublishedComicLink(canonical + "?lang=hi"))
        let file = try XCTUnwrap(Bundle.module.url(forResource: "publication", withExtension: "json"))
        let data = try Data(contentsOf: file)
        let http = try response(200, endpoint: link.endpoint)
        let preview = try PublishedComicClient.decode(data, response: http, for: link)
        XCTAssertEqual(preview.title, "मसाले की दौड़")
        XCTAssertEqual(preview.synopsis, "A courier races.")
        XCTAssertEqual(preview.pageCount, 2)
        XCTAssertEqual(preview.rating, "PG")
        let request = PublishedComicClient.request(for: link)
        XCTAssertEqual(request.url, link.endpoint)
        XCTAssertEqual(request.httpMethod, "GET")
        XCTAssertFalse(request.httpShouldHandleCookies)
        XCTAssertNil(request.value(forHTTPHeaderField: "Authorization"))
    }

    func testFailureStatesAndMalformedResponses() throws {
        let link = try XCTUnwrap(PublishedComicLink(canonical))
        let outcomes: [(Int, PublishedComicError)] = [
            (401, .denied), (403, .denied), (404, .inactive), (410, .inactive),
            (408, .temporarilyUnavailable), (429, .rateLimited), (500, .temporarilyUnavailable),
            (503, .temporarilyUnavailable), (302, .unavailable), (200, .unavailable)
        ]
        for (status, expected) in outcomes {
            let http = try response(status, endpoint: link.endpoint)
            XCTAssertThrowsError(try PublishedComicClient.decode(Data(), response: http, for: link)) {
                XCTAssertEqual($0 as? PublishedComicError, expected)
            }
        }
        let file = try XCTUnwrap(Bundle.module.url(forResource: "publication", withExtension: "json"))
        let fixture = try String(contentsOf: file, encoding: .utf8)
        let http = try response(200, endpoint: link.endpoint)
        let mismatched = Data(fixture.replacingOccurrences(of: slug, with: "AbCdEfGhIjKlMnOpQ").utf8)
        XCTAssertThrowsError(try PublishedComicClient.decode(mismatched, response: http, for: link))
    }

    // Legacy document from the publication service's legacy-snapshot.golden.json. Bilingual is
    // a smaller public projection using publicI18n's line-ID shape and the production edge URL map.
    private func bookFixture(_ name: String, _ mutate: ((inout [String: Any]) -> Void)? = nil) throws -> Data {
        let file = try XCTUnwrap(Bundle.module.url(forResource: name, withExtension: "json"))
        let data = try Data(contentsOf: file)
        guard let mutate else { return data }
        var object = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        mutate(&object)
        return try JSONSerialization.data(withJSONObject: object)
    }

    func testLegacySnapshotAndCoverLocator() throws {
        let link = try XCTUnwrap(PublishedComicLink(canonical + "?p=0"))
        let book = try PublishedBook(data: bookFixture("legacy-book"), for: link)
        let pages = book.pages(in: "en")
        XCTAssertEqual(pages.map(\.id), ["cover", "pg_1", "pg_2"])
        XCTAssertEqual(pages.map(\.number), [0, 1, 2])
        XCTAssertEqual(book.initialPage(in: pages), 0)
        XCTAssertNil(book.preview.rating)
        XCTAssertTrue(book.isUnlisted)
        // Its balloons lie over its art, and the app draws those itself.
        XCTAssertFalse(book.needsWebRenderer)
        XCTAssertEqual(pages.map(\.letters?.page), [nil, "pg_1", "pg_2"])
        XCTAssertTrue(pages[1].transcript.contains("Maya says: “Line 1.1”"))
        XCTAssertEqual(pages[1].imageURL?.host, "bdjfmxfmhqhzvgrhbbzm.supabase.co")
    }

    // MARK: Smaller copies

    private let storage = "https://bdjfmxfmhqhzvgrhbbzm.supabase.co/storage/v1/object/public/comic-assets/"
    private let copiesKey = "pub/KKKKKKKKKKKKKKKKKKKKKK/"

    /// The older document with other copies on its first page, and other addresses for them.
    private func firstPage(copies: Any?,
                           urls change: @escaping (inout [String: String]) -> Void = { _ in }) throws -> PublishedBookPage {
        let data = try bookFixture("legacy-book") { root in
            var doc = root["doc"] as! [String: Any], pages = doc["pages"] as! [[String: Any]]
            var render = pages[0]["render"] as! [String: Any], asset = render["asset"] as! [String: Any]
            asset["variants"] = copies
            render["asset"] = asset
            pages[0]["render"] = render
            doc["pages"] = pages
            root["doc"] = doc
            var urls = root["urls"] as! [String: String]
            change(&urls)
            root["urls"] = urls
        }
        let book = try PublishedBook(data: data, for: XCTUnwrap(PublishedComicLink(canonical)))
        return try XCTUnwrap(book.pages(in: "en").first { $0.id == "pg_1" })
    }

    private func copy(_ name: String, _ width: Any) -> [String: Any] { ["path": copiesKey + name, "w": width, "h": 720] }

    func testAPageKnowsItsSmallerCopies() throws {
        let book = try PublishedBook(data: bookFixture("legacy-book"), for: XCTUnwrap(PublishedComicLink(canonical)))
        let pages = book.pages(in: "en")
        XCTAssertEqual(pages.map { $0.smallImageURL?.absoluteString }, ["cover-e9b87b39ee7a", "page-d6a2f7ec9763", "page-b97a255be673"]
            .map { storage + copiesKey + $0 + "-w480.webp" })
        XCTAssertEqual(pages[1].mediumImageURL?.absoluteString, storage + copiesKey + "page-d6a2f7ec9763-w1080.webp")
        XCTAssertEqual(pages[1].imageURL?.absoluteString, storage + copiesKey + "page-d6a2f7ec9763.webp")
        // A comic that is kept has the pages' own files only.
        XCTAssertEqual(book.pictures, pages.compactMap(\.imageURL))
        XCTAssertFalse(book.pictures.contains { $0.absoluteString.contains("-w") })
    }

    func testTheNarrowestCopyThatIsWideEnoughIsTaken() throws {
        let names = ["page-1-w240.webp", "page-1-w480.webp", "page-1-w720.webp", "page-1-w1080.webp", "page-1-w1600.webp"]
        let widths = [240, 480, 720, 1_080, 1_600]
        let copies = Array(zip(names, widths).map { copy($0, $1) }.reversed())
        let page = try firstPage(copies: copies) { urls in
            for name in names { urls[self.copiesKey + name] = self.storage + self.copiesKey + name }
        }
        XCTAssertEqual(page.smallImageURL?.lastPathComponent, "page-1-w480.webp")
        XCTAssertEqual(page.mediumImageURL?.lastPathComponent, "page-1-w1080.webp")
        let onlySmall = try firstPage(copies: [copy("page-d6a2f7ec9763-w480.webp", 480)])
        XCTAssertNotNil(onlySmall.smallImageURL)
        XCTAssertNil(onlySmall.mediumImageURL)
    }

    /// A copy only saves data, so with a wrong one the page has its full file, and the comic opens as it did before.
    func testAPageWithoutAUsableCopyHasItsFullFile() throws {
        let known = copy("page-d6a2f7ec9763-w480.webp", 480)
        let path = copiesKey + "page-d6a2f7ec9763-w480.webp"
        let foreign = "pub/LLLLLLLLLLLLLLLLLLLLLL/page-d6a2f7ec9763-w480.webp"
        let cases: [(String, Any?, (inout [String: String]) -> Void)] = [
            ("an older document", nil, { _ in }),
            ("no copies", [Any](), { _ in }),
            ("copies that are no list", "none", { _ in }),
            ("a copy without a width", [["path": path]], { _ in }),
            ("an address that is missing", [known], { $0[path] = nil }),
            ("another address", [known], { $0[path] = "https://evil.test/" + path }),
            ("another publication's", [["path": foreign, "w": 480]], { $0[foreign] = self.storage + foreign }),
            ("a name no picture has", [copy("page-1-w480.svg", 480)],
             { $0[self.copiesKey + "page-1-w480.svg"] = self.storage + self.copiesKey + "page-1-w480.svg" }),
            ("a way out of the folder", [copy("../page-w480.webp", 480)],
             { $0[self.copiesKey + "../page-w480.webp"] = self.storage + self.copiesKey + "../page-w480.webp" }),
            ("a copy too small to use", [copy("page-d6a2f7ec9763-w480.webp", 399)], { _ in })
        ]
        for (name, copies, urls) in cases {
            let page = try firstPage(copies: copies, urls: urls)
            XCTAssertNil(page.smallImageURL, name)
            XCTAssertNil(page.mediumImageURL, name)
            XCTAssertEqual(page.imageURL?.lastPathComponent, "page-d6a2f7ec9763.webp", name)
        }
        // One that cannot be read does not take the others with it.
        let mixed = try firstPage(copies: [["path": 7], known, "x"] as [Any])
        XCTAssertEqual(mixed.smallImageURL?.lastPathComponent, "page-d6a2f7ec9763-w480.webp")
    }

    func testAWithheldPageHasNoCopiesEither() throws {
        let data = try bookFixture("legacy-book") { root in
            var doc = root["doc"] as! [String: Any], pages = doc["pages"] as! [[String: Any]]
            var render = pages[0]["render"] as! [String: Any]
            render["withheld"] = "safety"
            pages[0]["render"] = render
            doc["pages"] = pages
            root["doc"] = doc
        }
        let link = try XCTUnwrap(PublishedComicLink(canonical))
        let page = try XCTUnwrap(PublishedBook(data: data, for: link).pages(in: "en").first { $0.id == "pg_1" })
        XCTAssertTrue(page.isWithheld)
        XCTAssertNil(page.imageURL)
        XCTAssertNil(page.smallImageURL)
        XCTAssertNil(page.mediumImageURL)
        let kept = try XCTUnwrap(PublishedCopy.withoutWithheldPages(data))
        XCTAssertFalse(String(decoding: kept, as: UTF8.self).contains("page-d6a2f7ec9763"), "None of its addresses is kept.")
    }

    func testEditionFallbackAndVisualPanelOrder() throws {
        let link = try XCTUnwrap(PublishedComicLink(canonical + "?lang=hi-IN&p=2"))
        let book = try PublishedBook(data: bookFixture("bilingual-book"), for: link)
        XCTAssertEqual(book.selectedLanguage, "hi")
        XCTAssertEqual(book.languages, ["en", "hi"])
        XCTAssertEqual(book.title(in: "hi"), "मसाले की दौड़")
        XCTAssertTrue(book.isRightToLeft)
        let pages = book.pages(in: "hi")
        XCTAssertEqual(pages[book.initialPage(in: pages)].id, "pg_2")
        XCTAssertEqual(pages[0].transcript, "मसाले की दौड़\nA courier races.\nA cyclist races the rain.")
        XCTAssertTrue(pages[1].transcript.contains("Panel 1. Maya says: “चलो!” Caption: भोर में।"))
        XCTAssertTrue(pages[1].transcript.contains("Panel 2. Sound effect: KRAK"))
        XCTAssertTrue(pages[2].transcript.contains("Caption: कहानी पूरी हुई।"))
        XCTAssertTrue(pages[2].transcript.contains("Caption: Come back tomorrow."))
        XCTAssertEqual(pages[1].transcriptRuns.first { $0.text == "चलो!" }?.language, "hi")
        XCTAssertEqual(pages[2].transcriptRuns.first { $0.text == "Come back tomorrow." }?.language, "en")
        XCTAssertEqual(pages[0].transcriptRuns.last?.language, "en")
        XCTAssertEqual(book.pages(in: "en").map(\.id), pages.map(\.id))
        XCTAssertEqual(book.webURL(page: 2, language: "hi")?.absoluteString, canonical + "?p=2&lang=hi")
    }

    func testNarrationFollowsVisualOrderAndSpeaksOnlyTheWrittenLines() throws {
        let book = try PublishedBook(data: bookFixture("bilingual-book"), for: XCTUnwrap(PublishedComicLink(canonical)))
        let hindi = book.pages(in: "hi").map(\.narrationLines)
        XCTAssertEqual(hindi[0].map(\.text), ["मसाले की दौड़", "A courier races."])
        XCTAssertEqual(hindi[0].map(\.language), ["hi", "en"])
        XCTAssertEqual(hindi[1].map(\.text), ["चलो!", "भोर में।", "KRAK"])
        XCTAssertEqual(hindi[1].map(\.language), ["hi", "hi", "en"])
        XCTAssertEqual(hindi[2].map(\.text), ["कहानी पूरी हुई।", "Come back tomorrow."])
        XCTAssertEqual(hindi[2].map(\.language), ["hi", "en"])
        XCTAssertTrue(hindi.flatMap { $0 }.allSatisfy { $0.clipURL == nil })
    }

    func testNarrationUsesPublicClipsFromOnlyTheSelectedEdition() throws {
        let prefix = "pub/K1234567890abcdefghijk/audio-"
        let en = prefix + "111111111111.wav", hi = prefix + "222222222222.wav", regional = prefix + "333333333333.wav"
        let storage = "https://bdjfmxfmhqhzvgrhbbzm.supabase.co/storage/v1/object/public/comic-assets/"
        let data = try bookFixture("bilingual-book") { root in
            var doc = root["doc"] as! [String: Any]
            doc["castAudio"] = ["editions": [
                "en": ["ln_go": ["path": en, "ms": 900], "ln_caption": ["path": en, "ms": 900]],
                "hi-IN": ["ln_go": ["path": regional, "ms": 850]],
                "hi": ["title": ["path": hi, "ms": 400], "ln_go": ["path": hi, "ms": 1000]]
            ]]
            root["doc"] = doc
            var urls = root["urls"] as! [String: String]
            for path in [en, hi, regional] { urls[path] = storage + path }
            root["urls"] = urls
        }
        let book = try PublishedBook(data: data, for: XCTUnwrap(PublishedComicLink(canonical)))
        let hindi = book.pages(in: "hi")
        XCTAssertEqual(hindi[0].narrationLines.first?.clipURL?.absoluteString, storage + hi)
        XCTAssertEqual(hindi[1].narrationLines.map { $0.clipURL?.absoluteString }, [storage + hi, nil, nil])
        XCTAssertEqual(book.pages(in: "hi-IN")[1].narrationLines.first?.clipURL?.absoluteString, storage + regional)
        XCTAssertEqual(book.pages(in: "en-US")[1].narrationLines.map { $0.clipURL?.absoluteString }, [storage + en, storage + en, nil])
        XCTAssertTrue(book.pages(in: "fr")[1].narrationLines.allSatisfy { $0.clipURL == nil })
    }

    func testEmptyExactEditionUsesDeviceSpeechEvenWhenRegionalRecordingsExist() throws {
        let path = "pub/K1234567890abcdefghijk/audio-111111111111.wav"
        let storage = "https://bdjfmxfmhqhzvgrhbbzm.supabase.co/storage/v1/object/public/comic-assets/"
        let data = try bookFixture("bilingual-book") { root in
            var doc = root["doc"] as! [String: Any]
            doc["castAudio"] = ["editions": ["hi": [:], "hi-IN": ["ln_go": ["path": path, "ms": 500]]]]
            root["doc"] = doc
            var urls = root["urls"] as! [String: String]
            urls[path] = storage + path
            root["urls"] = urls
        }
        let book = try PublishedBook(data: data, for: XCTUnwrap(PublishedComicLink(canonical)))
        XCTAssertTrue(book.pages(in: "hi").flatMap(\.narrationLines).allSatisfy { $0.clipURL == nil })
        XCTAssertEqual(book.pages(in: "hi-IN")[1].narrationLines.first?.clipURL?.absoluteString, storage + path)
    }

    func testMissingMalformedAndForeignRecordingsFallBackIndividually() throws {
        let prefix = "pub/K1234567890abcdefghijk/"
        let good = prefix + "audio-111111111111.wav"
        let foreign = "pub/J1234567890abcdefghijk/audio-111111111111.wav"
        let missing = prefix + "audio-222222222222.wav"
        let query = prefix + "audio-333333333333.wav"
        let storage = "https://bdjfmxfmhqhzvgrhbbzm.supabase.co/storage/v1/object/public/comic-assets/"
        let data = try bookFixture("bilingual-book") { root in
            var doc = root["doc"] as! [String: Any]
            doc["castAudio"] = ["editions": ["hi": [
                "title": ["path": good, "ms": 601_000], "tagline": ["path": query, "ms": 99],
                "ln_go": ["path": foreign, "ms": 1000], "ln_caption": ["path": missing, "ms": 88],
                "ln_sound": 17, "ln_end": ["path": good, "ms": 400]
            ], "en": "unavailable"]]
            root["doc"] = doc
            var urls = root["urls"] as! [String: String]
            urls[good] = storage + good
            urls[foreign] = storage + foreign
            urls[query] = storage + query + "?token=expired"
            root["urls"] = urls
        }
        let book = try PublishedBook(data: data, for: XCTUnwrap(PublishedComicLink(canonical)))
        let hindi = book.pages(in: "hi").flatMap(\.narrationLines)
        XCTAssertEqual(hindi.compactMap(\.clipURL).map(\.absoluteString), [storage + good])
        XCTAssertEqual(hindi.first { $0.clipURL != nil }?.text, "कहानी पूरी हुई।")
    }

    func testLinesTellTheNarratorWhoSpeaksAndWhere() throws {
        let data = try bookFixture("bilingual-book") { root in
            var publication = root["publication"] as! [String: Any]
            var card = publication["card"] as! [String: Any]
            card["creator"] = " Asha Rao "
            publication["card"] = card
            root["publication"] = publication
        }
        let link = try XCTUnwrap(PublishedComicLink(canonical))
        let book = try PublishedBook(data: data, for: link)
        XCTAssertEqual(book.creator, "Asha Rao")
        XCTAssertNil(try PublishedBook(data: bookFixture("bilingual-book"), for: link).creator)
        let pages = book.pages(in: "hi").map(\.narrationLines)
        XCTAssertEqual(pages[0].map(\.key), ["title", "tagline"])
        XCTAssertEqual(pages[0].map(\.kind), [.title, .tagline])
        XCTAssertEqual(pages[1].map(\.key), ["ln_go", "ln_caption", "ln_sound"])
        XCTAssertEqual(pages[1].map(\.kind), [.speech, .caption, .sfx])
        XCTAssertEqual(pages[1].map(\.speaker), ["c_1", nil, nil])
        // This book reads right to left, so the panel on the right comes first.
        XCTAssertEqual(pages[1].map { $0.place?.x }, [0.55, 0.55, 0])
        XCTAssertTrue(pages[2].allSatisfy { $0.place == nil })
    }

    /// The transcript sets each line by itself, with who says it, and Read to me finds the same lines by their ids.
    func testTheTranscriptIsAScriptWithItsSpeakers() throws {
        let link = try XCTUnwrap(PublishedComicLink(canonical))
        let book = try PublishedBook(data: bookFixture("bilingual-book"), for: link)
        let pages = book.pages(in: "hi")
        let cover = pages[0].script.panels.flatMap(\.lines)
        XCTAssertEqual(cover.map(\.kind), [.spoken(.title), .spoken(.tagline), .picture])
        XCTAssertEqual(cover.map(\.narrationID), ["cover:title", "cover:tagline", nil])

        // Right to left: the panel on the right is the first.
        XCTAssertEqual(pages[1].panels.map(\.x), [0.55, 0])
        let spoken = pages[1].script.panels.filter { $0.number != nil }
        XCTAssertEqual(spoken.map(\.number), [1, 2])
        let lines = spoken.flatMap(\.lines).filter { $0.narrationID != nil }
        XCTAssertEqual(lines.map(\.kind), [.spoken(.speech), .spoken(.caption), .spoken(.sfx)])
        XCTAssertEqual(lines.map(\.name), [SpeakerName("Maya", language: "en"), nil, nil])
        XCTAssertEqual(lines.map(\.manner), [nil, nil, "Sound effect"])
        XCTAssertEqual(lines.map(\.text), ["चलो!", "भोर में।", "KRAK"])

        let narration = NarrationScript(edition: "hi", pages: pages.map { page in
            .init(id: page.id, lines: page.narrationLines.map {
                .init(key: $0.key, text: $0.text, language: $0.language, kind: $0.kind, name: $0.name)
            })
        })
        XCTAssertEqual(pages.flatMap { $0.script.panels.flatMap(\.lines).compactMap(\.narrationID) },
                       narration.lines.map(\.id))
        XCTAssertEqual(narration.lines.map { $0.name?.text }.prefix(4), [nil, nil, "Maya", nil])
        XCTAssertTrue(pages.allSatisfy { page in
            page.script.panels.flatMap(\.lines).allSatisfy { page.transcript.contains($0.text) }
        }, "VoiceOver hears the same words on the page")
    }

    /// A busy studio counts by the minute: the quiet tries would all come too early, with nothing said meanwhile.
    func testOnlyAWakingStudioOrADroppedConnectionIsAskedAgain() {
        for error in [PublishedComicError.temporarilyUnavailable, URLError(.timedOut),
                      URLError(.networkConnectionLost)] as [Error] {
            XCTAssertEqual(PublishedComicError.outcome(of: error), .transient(retryAfter: nil), "\(error)")
        }
        for error in [PublishedComicError.inactive, .denied, .rateLimited, .unavailable] {
            XCTAssertEqual(PublishedComicError.outcome(of: error), .definite(status: nil, code: nil), "\(error)")
        }
        XCTAssertEqual(PublishedComicError.outcome(of: CancellationError()), .cancelled)
    }

    func testAFailureIsSaidAsTheReaderKnowsIt() {
        XCTAssertEqual(PublishedComicError(loading: PublishedComicError.denied), .denied)
        XCTAssertEqual(PublishedComicError(loading: URLError(.notConnectedToInternet)), .temporarilyUnavailable)
        XCTAssertEqual(PublishedComicError(loading: URLError(.dataNotAllowed)), .temporarilyUnavailable)
        XCTAssertEqual(PublishedComicError(loading: URLError(.badServerResponse)), .unavailable)
        XCTAssertEqual(PublishedComicError(loading: CocoaError(.fileReadCorruptFile)), .unavailable)
    }

    /// A hotel's sign-in page is no reason to take the pages away; a comic that is gone is.
    func testOnlyAComicThatIsGoneOrClosedLeavesTheScreen() {
        XCTAssertTrue(PublishedComicError.inactive.closesComic)
        XCTAssertTrue(PublishedComicError.denied.closesComic)
        for problem in [PublishedComicError.rateLimited, .temporarilyUnavailable, .unavailable] {
            XCTAssertFalse(problem.closesComic)
        }
    }

    func testUnavailablePagesAndFallbackWhenNoCover() throws {
        let link = try XCTUnwrap(PublishedComicLink(canonical + "?p=2&lang=de"))
        let data = try bookFixture("bilingual-book") { root in
            var doc = root["doc"] as! [String: Any]
            doc["cover"] = ["render": ["status": "none"]]
            var pages = doc["pages"] as! [[String: Any]]
            pages[1]["n"] = 3
            doc["pages"] = pages + [["id": "undrawn", "n": 2, "render": ["status": "none"]]]
            root["doc"] = doc
        }
        let book = try PublishedBook(data: data, for: link)
        let pages = book.pages(in: "en")
        XCTAssertEqual(pages.map(\.number), [1, 3])
        XCTAssertEqual(pages[book.initialPage(in: pages)].number, 1)
        XCTAssertEqual(book.selectedLanguage, book.defaultLanguage)
        XCTAssertEqual(book.index(for: 0, in: pages), 0)
        XCTAssertEqual(book.index(for: 500, in: pages), 1)
    }

    /// Every page of a book with a page design is drawn whole, whatever its words are and wherever they are set.
    func testThePagesOfADesignedBookAreDrawnWhole() throws {
        let link = try XCTUnwrap(PublishedComicLink(canonical))
        for lettering in ["overlay", "in_art"] {
            for id in ["classic", "story_under", "editorial"] {
                let data = try bookFixture("bilingual-book") { root in
                    var doc = root["doc"] as! [String: Any]
                    var format = doc["format"] as! [String: Any]
                    format["lettering"] = lettering
                    doc["format"] = format
                    doc["pageDesign"] = ["id": id, "paper": "kraft", "frames": "rough", "grain": true]
                    root["doc"] = doc
                }
                let book = try PublishedBook(data: data, for: link)
                XCTAssertFalse(book.needsWebRenderer)
                let pages = book.pages(in: "hi")
                XCTAssertEqual(pages.map(\.sheet?.letters.page), id == "classic" ? [nil, nil, nil] : [nil, "pg_1", "pg_2"],
                               "\(id), \(lettering)")
                XCTAssertEqual(pages.map(\.files.count), [1, 1, 1])
                // The words are the transcript's as well, each in its own language.
                XCTAssertEqual(pages[2].transcriptRuns.filter { $0.language == "hi" }.map(\.text), ["कहानी पूरी हुई।"])
            }
        }
    }

    /// Letters the app draws, letters in the art, and pages only the web puts together.
    func testWhoDrawsTheLettersOfAPage() throws {
        let link = try XCTUnwrap(PublishedComicLink(canonical))
        func book(_ change: @escaping (inout [String: Any]) -> Void) throws -> PublishedBook {
            try PublishedBook(data: bookFixture("bilingual-book") { root in
                var doc = root["doc"] as! [String: Any]
                change(&doc)
                root["doc"] = doc
            }, for: link)
        }
        func changing(_ page: Int, _ doc: inout [String: Any], _ change: (inout [String: Any]) -> Void) {
            var pages = doc["pages"] as! [[String: Any]]
            change(&pages[page])
            doc["pages"] = pages
        }
        let answer = try bookFixture("bilingual-book")
        let plain = try PublishedBook(data: answer, for: link)
        let pages = plain.pages(in: "hi")
        XCTAssertFalse(plain.needsWebRenderer)
        XCTAssertEqual(pages.map(\.letters?.page), [nil, "pg_1", "pg_2"])
        XCTAssertEqual(pages[1].letters?.language, "hi")
        XCTAssertNotEqual(pages[1].letters, plain.pages(in: "en")[1].letters)
        XCTAssertEqual(pages[1].letters.map { try? PublishedBook(data: $0.book.answer, for: link).languages }, ["en", "hi"])
        // The same answer again is the same book: no page is drawn anew.
        XCTAssertTrue(pages == (try PublishedBook(data: Data(answer), for: link)).pages(in: "hi"))

        // Letters in the art, or no words at all.
        XCTAssertEqual(try book { $0["format"] = ["lettering": "in_art", "language": "en"] }.pages(in: "en").compactMap(\.letters), [])
        let silent = try book { doc in changing(0, &doc) { $0["panels"] = [] } }.pages(in: "en")
        XCTAssertNil(silent[1].letters)
        XCTAssertFalse(silent[1].needsWebRenderer)

        // A page in motion or with one of the web's stickers is the web's, letters and all. The others are not.
        let sticker = ["id": "l", "kind": "image", "src": ["lib": ["id": "star"]]] as [String: Any]
        for part in [["layers": [["id": "o", "kind": "shape"], sticker]], ["motion": ["id": "m"]]] as [[String: Any]] {
            let mixed = try book { doc in changing(0, &doc) { $0.merge(part) { $1 } } }
            XCTAssertTrue(mixed.needsWebRenderer)
            XCTAssertEqual(mixed.pages(in: "en").map(\.needsWebRenderer), [false, true, false], "\(part.keys)")
            XCTAssertEqual(mixed.pages(in: "en").map(\.letters?.page), [nil, nil, "pg_2"], "\(part.keys)")
            XCTAssertTrue(mixed.pages(in: "en").allSatisfy { $0.sheet == nil }, "\(part.keys)")
        }

        // Anything else printed over a page is drawn with it. A guide of the studio's is not printed.
        for (layer, isDrawn) in [(["id": "o", "kind": "shape"], true), (["id": "o", "kind": "effect", "fx": ["gen": "newer"]], true),
                                 (["id": "o", "print": "odd", "src": 7], true), (["id": "o", "print": false], false),
                                 (sticker.merging(["print": false]) { $1 }, false)] as [([String: Any], Bool)] {
            let page = try book { doc in changing(0, &doc) { $0["layers"] = [layer] } }.pages(in: "en")[1]
            XCTAssertFalse(page.needsWebRenderer)
            XCTAssertEqual([page.sheet?.letters.page, page.letters?.page], isDrawn ? ["pg_1", nil] : [nil, "pg_1"], "\(layer)")
        }
        // Also in a book with its words in the art.
        let inArt = try book { doc in
            doc["format"] = ["lettering": "in_art", "language": "en"]
            changing(1, &doc) { $0["layers"] = [["id": "o", "kind": "shape"]] }
        }
        XCTAssertEqual(inArt.pages(in: "en").map(\.sheet?.letters.page), [nil, nil, "pg_2"])

        // More words than the engine takes: the web's page from the start, and the others stay the app's.
        for (lines, letters, fits) in [(24, 10, true), (25, 10, false), (24, 125, true), (24, 126, false)] {
            let wordy = try book { doc in
                changing(0, &doc) { page in
                    var panels = page["panels"] as! [[String: Any]]
                    let line = ["kind": "speech", "text": String(repeating: "a", count: letters)]
                    panels[0]["lines"] = (0..<lines).map { line.merging(["id": "many_\($0)"]) { $1 } }
                    for other in panels.indices.dropFirst() { panels[other]["lines"] = [] }
                    page["panels"] = panels
                }
            }
            XCTAssertEqual(wordy.pages(in: "en").map(\.letters?.page), [nil, fits ? "pg_1" : nil, "pg_2"], "\(lines) × \(letters)")
            XCTAssertEqual(wordy.pages(in: "en").map(\.needsWebRenderer), [false, !fits, false], "\(lines) × \(letters)")
            XCTAssertEqual(wordy.needsWebRenderer, !fits)
        }

        // A cover without words of its own, a line above the title, and a badge.
        for words in [["lettering": "overlay"], ["kicker": "A paper tale"], ["badge": ["text": "No. 2"]]] as [[String: Any]] {
            let covered = try book { doc in
                doc["cover"] = (doc["cover"] as! [String: Any]).merging(words) { $1 }
            }
            XCTAssertEqual(covered.pages(in: "hi")[0].letters?.page, LetterSource.cover, "\(words.keys)")
            XCTAssertFalse(covered.needsWebRenderer)
        }
    }

    /// The bilingual book with frames on its first page: `sources` are the names of their pictures, nil for a part of the
    /// page's own drawing.
    private func framedBook(_ sources: [String?], change: @escaping (inout [String: Any]) -> Void = { _ in }) throws -> PublishedBook {
        let data = try bookFixture("bilingual-book") { root in
            var doc = root["doc"] as! [String: Any], pages = doc["pages"] as! [[String: Any]]
            var urls = root["urls"] as! [String: String]
            pages[0]["artMode"] = "panels"
            var panels = pages[0]["panels"] as! [[String: Any]]
            for (index, source) in sources.enumerated() {
                var frame: [String: Any] = ["box": ["x": 0.1, "y": 0.1 + 0.4 * Double(index), "w": 0.8, "h": 0.35]]
                if let source {
                    let path = "pub/K1234567890abcdefghijk/" + source
                    frame["src"] = ["path": path]
                    urls[path] = self.storage + path
                }
                panels[index]["frame"] = frame
            }
            pages[0]["panels"] = panels
            doc["pages"] = pages
            root["doc"] = doc
            root["urls"] = urls
            change(&root)
        }
        return try PublishedBook(data: data, for: XCTUnwrap(PublishedComicLink(canonical)))
    }

    func testAPageInFramesIsDrawnFromThePicturesItNames() throws {
        let book = try framedBook(["take-2.webp", nil])
        XCTAssertFalse(book.needsWebRenderer)
        let pages = book.pages(in: "hi")
        XCTAssertEqual(pages.map { $0.sheet != nil }, [false, true, false])
        let page = pages[1]
        XCTAssertEqual(page.sheet?.letters.page, "pg_1")
        XCTAssertEqual(page.sheet?.letters.language, "hi")
        XCTAssertNil(page.letters, "the sheet has them")
        XCTAssertEqual(page.files.map(\.lastPathComponent), ["page-0123456789ab.webp", "take-2.webp"])
        XCTAssertEqual(page.sheet?.url(of: "pub/K1234567890abcdefghijk/take-2.webp"), page.files.last)
        XCTAssertTrue(page.isFramed)
        XCTAssertEqual(page.panels.count, 2)
        XCTAssertEqual(page.panelNames, ["pn_1_1": page.panels[0], "pn_1_2": page.panels[1]])
        XCTAssertEqual(pages[2].letters?.page, "pg_2")
        XCTAssertEqual(book.pagePictures.map { $0.map(\.lastPathComponent) },
                       [["page-0123456789ab.webp", "take-2.webp"], ["p2-0123456789ab.webp"]])
        XCTAssertEqual(book.pictures.map(\.lastPathComponent),
                       ["cover-0123456789ab.webp", "page-0123456789ab.webp", "take-2.webp", "p2-0123456789ab.webp"])

        // Every frame has a picture of its own, so the page's drawing is not asked for. It need not have one.
        XCTAssertEqual(try framedBook(["take-2.webp", "take-3.webp"]).pages(in: "en")[1].files.map(\.lastPathComponent),
                       ["take-2.webp", "take-3.webp"])
        let undrawn = try framedBook(["take-2.webp", "take-3.webp"]) { root in
            var doc = root["doc"] as! [String: Any], pages = doc["pages"] as! [[String: Any]]
            pages[0]["render"] = ["status": "none"]
            doc["pages"] = pages
            root["doc"] = doc
        }.pages(in: "en")[1]
        XCTAssertNil(undrawn.imageURL)
        XCTAssertNotNil(undrawn.sheet)
    }

    /// The pictures laid over a page belong to it as those in its frames do, and one without an address costs only the page.
    func testAPageWithOverlaysNamesTheirPictures() throws {
        let key = "pub/K1234567890abcdefghijk/", (lamp, gone, guide) = ("lamp.webp", "gone.webp", "guide.webp")
        let book = try PublishedBook(data: bookFixture("bilingual-book") { root in
            var doc = root["doc"] as! [String: Any], pages = doc["pages"] as! [[String: Any]]
            var urls = root["urls"] as! [String: String]
            for name in [lamp, guide] { urls[key + name] = self.storage + key + name }
            pages[0]["layers"] = [lamp, gone, lamp].map { ["id": $0, "kind": "image", "src": ["path": key + $0]] as [String: Any] }
                + [["id": "g", "kind": "image", "print": false, "src": ["path": key + guide]] as [String: Any]]
            doc["pages"] = pages
            root["doc"] = doc
            root["urls"] = urls
        }, for: XCTUnwrap(PublishedComicLink(canonical)))
        let page = book.pages(in: "en")[1]
        XCTAssertEqual(page.files.map(\.lastPathComponent), ["page-0123456789ab.webp", lamp])
        XCTAssertNotNil(page.sheet?.url(of: key + lamp))
        XCTAssertNil(page.sheet?.url(of: key + gone))
        XCTAssertEqual(book.pictures.map(\.lastPathComponent),
                       ["cover-0123456789ab.webp", "page-0123456789ab.webp", lamp, "p2-0123456789ab.webp"])
    }

    private func castBook(_ cast: [[String: Any]], castPage: Bool = true, without missing: String? = nil,
                          change: @escaping (inout [String: Any]) -> Void = { _ in }) throws -> PublishedBook {
        try PublishedBook(data: bookFixture("bilingual-book") { root in
            var doc = root["doc"] as! [String: Any], urls = root["urls"] as! [String: String]
            for case let sheet as [String: Any] in cast.map({ $0["sheet"] }) {
                guard let path = (sheet["asset"] as? [String: Any])?["path"] as? String, path != missing else { continue }
                urls[path] = self.storage + path
            }
            doc["cast"] = cast
            doc["book"] = ["castPage": castPage]
            change(&doc)
            root["doc"] = doc
            root["urls"] = urls
        }, for: XCTUnwrap(PublishedComicLink(canonical)))
    }

    private func castMember(_ id: String, _ name: String, _ tier: String, picture: String?, w: Double = 600, h: Double = 800,
                            status: String = "ready") -> [String: Any] {
        guard let picture else { return ["id": id, "name": name, "tier": tier, "sheet": ["status": "none", "history": []]] }
        let asset = ["path": "pub/K1234567890abcdefghijk/" + picture, "source": "generated", "at": 0, "w": w, "h": h] as [String: Any]
        return ["id": id, "name": name, "tier": tier, "sheet": ["status": status, "history": [], "asset": asset] as [String: Any]]
    }

    func testTheCastHasAPageOfItsOwnAfterTheCover() throws {
        let cast = [castMember("c_2", "Old Toma", "support", picture: "cast-toma.webp"),
                    castMember("c_1", "Maya", "lead", picture: "cast-maya.webp", w: 1_536, h: 1_024, status: "stale"),
                    castMember("c_3", "Nobody drew me", "lead", picture: nil)]
        let book = try castBook(cast)
        XCTAssertFalse(book.needsWebRenderer)
        for language in ["en", "hi"] {
            let pages = book.pages(in: language)
            XCTAssertEqual(pages.map(\.id), ["cover", "cast", "pg_1", "pg_2"])
            XCTAssertEqual(pages.map(\.number), [0, 0, 1, 2])
            XCTAssertEqual(pages.map(\.place), [0, -1, 1, 2])
            let page = pages[1]
            XCTAssertTrue(page.isCast)
            XCTAssertNil(page.imageURL)
            XCTAssertEqual(page.sheet?.letters.page, "cast")
            XCTAssertEqual(page.sheet?.letters.language, language)
            XCTAssertEqual(page.files.map(\.lastPathComponent), ["cast-maya.webp", "cast-toma.webp"])
            // The page's name comes first by itself.
            XCTAssertEqual(page.transcript, "Maya, Lead.\nOld Toma, Support.")
            XCTAssertEqual(page.script.panels.map { $0.lines.map(\.text) }, [["Meet the cast.", "Maya, Lead.", "Old Toma, Support."]])
            XCTAssertEqual(page.script.panels[0].lines.map(\.narrationID), ["cast:cast", nil, nil])
            // The web reads it in English, whatever the edition.
            XCTAssertEqual(page.narrationLines.map(\.text), ["Meet the cast: Maya, Old Toma."])
            XCTAssertEqual(page.narrationLines.map(\.language), ["en"])
            XCTAssertEqual(page.narrationLines.map(\.kind), [.caption])
            XCTAssertEqual(page.narrationLines.map(\.key), ["cast"])
            // The other pages are the app's as in any book.
            XCTAssertEqual(pages.map(\.letters?.page), [nil, nil, "pg_1", "pg_2"])
        }
        XCTAssertEqual(book.pictures.map(\.lastPathComponent),
                       ["cover-0123456789ab.webp", "cast-maya.webp", "cast-toma.webp", "page-0123456789ab.webp",
                        "p2-0123456789ab.webp"])
        XCTAssertEqual(book.pagePictures.map { $0.map(\.lastPathComponent) },
                       [["page-0123456789ab.webp"], ["p2-0123456789ab.webp"]], "it has no number, so it does not count")
    }

    func testTheCastIsReadInItsRecording() throws {
        let clip = "pub/K1234567890abcdefghijk/audio-111111111111.wav"
        let maya = castMember("c_1", "Maya", "lead", picture: "cast-maya.webp")
        let data = try bookFixture("bilingual-book") { root in
            var doc = root["doc"] as! [String: Any], urls = root["urls"] as! [String: String]
            doc["cast"] = [maya]
            doc["book"] = ["castPage": true]
            doc["castAudio"] = ["editions": ["hi": ["cast": ["path": clip, "ms": 900]]]]
            for path in [clip, "pub/K1234567890abcdefghijk/cast-maya.webp"] { urls[path] = self.storage + path }
            root["doc"] = doc
            root["urls"] = urls
        }
        let book = try PublishedBook(data: data, for: XCTUnwrap(PublishedComicLink(canonical)))
        XCTAssertEqual(book.pages(in: "hi")[1].narrationLines.map(\.clipURL?.absoluteString), [storage + clip])
        XCTAssertEqual(book.pages(in: "en")[1].narrationLines.map(\.clipURL), [nil])
    }

    func testWhenTheCastHasNoPage() throws {
        let maya = castMember("c_1", "Maya", "lead", picture: "cast-maya.webp")
        XCTAssertEqual(try castBook([maya]).pages(in: "en").count, 4)
        for (what, book) in [("the author has it off", try castBook([maya], castPage: false)),
                             ("nobody is drawn", try castBook([castMember("c_1", "Maya", "lead", picture: nil)])),
                             ("a new picture is on its way", try castBook([castMember("c_1", "Maya", "lead", picture: "a.webp",
                                                                                      status: "queued")])),
                             ("its size is not known", try castBook([castMember("c_1", "Maya", "lead", picture: "a.webp", w: 0)])),
                             ("the entry cannot be read", try castBook([["id": "c_1", "name": "Maya", "sheet": "odd"]]))] {
            XCTAssertEqual(book.pages(in: "en").map(\.id), ["cover", "pg_1", "pg_2"], what)
            XCTAssertEqual(book.pictures.count, 3, what)
        }
    }

    /// Two pages have no number. Nothing outside the reader can tell them apart, so a link or a kept place finds the cover.
    func testTheCastsPageIsFoundByItsPlaceAlone() throws {
        let book = try castBook([castMember("c_1", "Maya", "lead", picture: "cast-maya.webp")])
        let pages = book.pages(in: "en")
        XCTAssertEqual(pages.map { book.index(for: $0.place, in: pages) }, [0, 1, 2, 3])
        XCTAssertEqual(pages.map { book.index(for: $0.number, in: pages) }, [0, 0, 2, 3])
        XCTAssertEqual(pages[book.initialPage(in: pages)].number, 1, "where the author has it start")
        XCTAssertEqual(book.webURL(page: pages[1].number, language: "en"), book.webURL(page: 0, language: "en"))
        let without = try castBook([], castPage: false)
        XCTAssertEqual(without.index(for: CastPage.place, in: without.pages(in: "en")), 0, "the page was taken out meanwhile")

        // It stands alone where two show side by side, as on the web, unless the author has the first page on the left.
        XCTAssertEqual(book.pagesAlone, 2)
        XCTAssertEqual(try castBook([castMember("c_1", "Maya", "lead", picture: "a.webp")]) {
            $0["book"] = ["castPage": true, "firstPageRight": false]
        }.pagesAlone, 1)
        XCTAssertEqual(try castBook([castMember("c_1", "Maya", "lead", picture: "a.webp")]) { $0["cover"] = nil }.pagesAlone, 0)
        XCTAssertEqual(without.pagesAlone, 1)
    }

    /// An issue opens with the story so far, before its cast. The app draws the page and does not read it aloud.
    func testTheStorySoFarHasAPageOfItsOwnBeforeTheCast() throws {
        let recap = ["on": true, "text": "Maya found the lamp.\n It hums. "] as [String: Any]
        let maya = castMember("c_1", "Maya", "lead", picture: "cast-maya.webp")
        func book(castPage: Bool = true, _ previously: Any?,
                  change: @escaping (inout [String: Any]) -> Void = { _ in }) throws -> PublishedBook {
            try castBook([maya]) { doc in
                var settings = ["castPage": castPage] as [String: Any]
                settings["previously"] = previously
                doc["book"] = settings
                change(&doc)
            }
        }
        let issue = try book(recap)
        XCTAssertFalse(issue.needsWebRenderer)
        for language in ["en", "hi"] {
            let pages = issue.pages(in: language)
            XCTAssertEqual(pages.map(\.id), ["cover", "previously", "cast", "pg_1", "pg_2"])
            XCTAssertEqual(pages.map(\.number), [0, 0, 0, 1, 2])
            XCTAssertEqual(pages.map(\.place), [0, -2, -1, 1, 2])
            XCTAssertEqual(pages.map { issue.index(for: $0.place, in: pages) }, [0, 1, 2, 3, 4])
            XCTAssertEqual(pages.map { issue.index(atOrBefore: $0.place, in: pages) }, [0, 1, 2, 3, 4])
            XCTAssertEqual(pages.map { issue.index(for: $0.number, in: pages) }, [0, 0, 0, 3, 4])
            let page = pages[1]
            XCTAssertTrue(page.isRecap)
            XCTAssertNil(page.imageURL)
            XCTAssertEqual(page.sheet?.letters.page, "previously")
            XCTAssertEqual(page.sheet?.letters.language, language)
            XCTAssertEqual(page.sheet?.pictures, [])
            XCTAssertEqual(page.transcriptRuns.map(\.text), ["Maya found the lamp. It hums."])
            XCTAssertEqual(page.transcriptRuns.map(\.language), ["en"], "nobody has translated it")
            XCTAssertEqual(page.script.panels.map { $0.lines.map(\.text) }, [["Previously…", "Maya found the lamp. It hums."]])
            XCTAssertEqual(page.narrationLines, [])
        }
        // A book that is all pictures otherwise is drawn here for this page alone.
        let plain = try book(castPage: false, recap) { $0["format"] = ["language": "en", "lettering": "in_art"] }
        XCTAssertEqual(plain.pages(in: "en").map { $0.sheet != nil }, [false, true, false, false])

        for (what, previously) in [("off", ["on": false, "text": "Maya found the lamp."]), ("empty", ["on": true, "text": " "]),
                                   ("without words", ["on": true]), ("another kind", "odd"), ("another kind of words", ["on": true, "text": 7]),
                                   ("none", nil)] as [(String, Any?)] {
            XCTAssertEqual(try book(previously).pages(in: "en").map(\.id), ["cover", "cast", "pg_1", "pg_2"], what)
        }
    }

    /// The page numbers of a design stand on the outer edges as if there were no recap, so the pairs are the same with it.
    func testTheStorySoFarPartsNoPair() throws {
        for number in 0..<16 {
            let (hasCover, isRight, hasCast, isDesigned) = (number & 1 == 0, number & 2 == 0, number & 4 == 0, number & 8 == 0)
            func pairs(hasRecap: Bool) throws -> [[String]] {
                let book = try castBook([castMember("c_1", "Maya", "lead", picture: "a.webp")]) { doc in
                    var settings = ["castPage": hasCast, "firstPageRight": isRight] as [String: Any]
                    if hasRecap { settings["previously"] = ["on": true, "text": "Maya found the lamp."] }
                    doc["book"] = settings
                    if isDesigned { doc["pageDesign"] = ["id": "editorial"] }
                    if !hasCover { doc["cover"] = nil }
                }
                let pages = book.pages(in: "en")
                XCTAssertEqual(pages.contains(where: \.isRecap), hasRecap)
                return stride(from: book.pagesAlone, to: pages.count, by: 2).map { first in
                    pages[first..<min(first + 2, pages.count)].filter { !$0.isRecap }.map(\.id)
                }.filter { $0.count == 2 }
            }
            XCTAssertEqual(try pairs(hasRecap: true), try pairs(hasRecap: false),
                           "cover \(hasCover), first page right \(isRight), cast \(hasCast), design \(isDesigned)")
        }
        let design = try castBook([], castPage: false) {
            $0["pageDesign"] = ["id": "editorial"]
            $0["book"] = ["previously": ["on": true, "text": "Maya found the lamp."]]
        }
        XCTAssertEqual(design.pagesAlone, 1, "the recap is on the left of the first page")
    }

    func testAMissingPictureOfTheCastCostsOnlyItsPage() throws {
        let path = "pub/K1234567890abcdefghijk/cast-maya.webp"
        let book = try castBook([castMember("c_1", "Maya", "lead", picture: "cast-maya.webp")], without: path)
        let pages = book.pages(in: "en")
        XCTAssertEqual(pages.count, 4)
        XCTAssertEqual(pages[1].sheet?.pictures, [])
        XCTAssertEqual(pages[1].transcript, "Maya, Lead.")
        XCTAssertEqual(pages.map(\.needsWebRenderer), [false, false, false, false])
    }

    /// A frame's picture without an address that can be trusted concerns its page alone, which then says so when the
    /// engine asks for it. A page's own drawing is as strict as it was.
    func testABadPictureInAFrameCostsOnlyItsPage() throws {
        let path = "pub/K1234567890abcdefghijk/take-2.webp"
        for value in [nil, "https://example.com/" + path, storage + path + "?token=example",
                      storage + "pub/K1234567890abcdefghijk/another.webp"] {
            let book = try framedBook(["take-2.webp", nil]) { root in
                var urls = root["urls"] as! [String: String]
                urls[path] = value
                root["urls"] = urls
            }
            let pages = book.pages(in: "en")
            XCTAssertEqual(pages.count, 3)
            XCTAssertNil(pages[1].sheet?.url(of: path))
            XCTAssertEqual(pages[1].files.map(\.lastPathComponent), ["page-0123456789ab.webp"])
        }
        // Another comic's picture is no better.
        let foreign = "pub/L1234567890abcdefghijk/take-2.webp"
        let book = try framedBook([nil, nil]) { root in
            var doc = root["doc"] as! [String: Any], pages = doc["pages"] as! [[String: Any]]
            var panels = pages[0]["panels"] as! [[String: Any]], frame = panels[0]["frame"] as! [String: Any]
            frame["src"] = ["path": foreign]
            panels[0]["frame"] = frame
            pages[0]["panels"] = panels
            doc["pages"] = pages
            root["doc"] = doc
            var urls = root["urls"] as! [String: String]
            urls[foreign] = self.storage + foreign
            root["urls"] = urls
        }
        XCTAssertNil(book.pages(in: "en")[1].sheet?.url(of: foreign))
        XCTAssertThrowsError(try framedBook(["take-2.webp", nil]) { root in
            var urls = root["urls"] as! [String: String]
            urls["pub/K1234567890abcdefghijk/page-0123456789ab.webp"] = nil
            root["urls"] = urls
        })
    }

    func testOnlyABookWithAPageDesignPairsItsPagesAsTheDesignCounts() throws {
        func book(_ change: @escaping (inout [String: Any]) -> Void) throws -> PublishedBook {
            try PublishedBook(data: bookFixture("bilingual-book") { root in
                var doc = root["doc"] as! [String: Any]
                change(&doc)
                root["doc"] = doc
            }, for: XCTUnwrap(PublishedComicLink(canonical)))
        }
        let design = ["id": "editorial"]
        XCTAssertEqual(try book { _ in }.pagesAlone, 1)
        XCTAssertEqual(try book { $0["pageDesign"] = ["id": "classic"] }.pagesAlone, 1)
        XCTAssertEqual(try book { $0["pageDesign"] = design }.pagesAlone, 2)
        XCTAssertEqual(try book { $0["pageDesign"] = design; $0["book"] = ["firstPageRight": false] }.pagesAlone, 1)
        XCTAssertEqual(try book { $0["pageDesign"] = design; $0["cover"] = nil }.pagesAlone, 0)
        // A handmade book and a webtoon have no design, whatever is stored.
        for change in [{ $0["handmade"] = ["v": 1] }, { $0["format"] = ["kind": "webtoon", "language": "en"] }] as [(inout [String: Any]) -> Void] {
            let plain = try book { $0["pageDesign"] = design; change(&$0) }
            XCTAssertEqual(plain.pagesAlone, 1)
            XCTAssertTrue(plain.pages(in: "en").allSatisfy { $0.sheet == nil && !$0.needsWebRenderer })
        }
    }

    func testRejectsForeignOrMisaddressedAssetsAndPrivateVisibility() throws {
        let link = try XCTUnwrap(PublishedComicLink(canonical))
        let path = "pub/K1234567890abcdefghijk/cover-0123456789ab.webp"
        let storage = "https://bdjfmxfmhqhzvgrhbbzm.supabase.co/storage/v1/object/public/comic-assets/"
        for value in ["https://example.com/" + path, storage + path + "?token=example",
                      storage + "pub/K1234567890abcdefghijk/another.webp"] {
            let data = try bookFixture("bilingual-book") { root in
                var urls = root["urls"] as! [String: String]
                urls[path] = value
                root["urls"] = urls
            }
            XCTAssertThrowsError(try PublishedBook(data: data, for: link))
        }
        let privateData = try bookFixture("bilingual-book") { root in
            var publication = root["publication"] as! [String: Any]
            publication["visibility"] = "private"
            root["publication"] = publication
        }
        XCTAssertThrowsError(try PublishedBook(data: privateData, for: link))
    }

    func testWithheldPageDoesNotRequestImageAndEmbedHonorsAuthorSetting() throws {
        let data = try bookFixture("bilingual-book") { root in
            var doc = root["doc"] as! [String: Any]
            var pages = doc["pages"] as! [[String: Any]]
            pages[0]["render"] = ["withheld": "safety", "asset": ["path": "private/art"]]
            doc["pages"] = pages
            root["doc"] = doc
            var pub = root["publication"] as! [String: Any]
            pub["allowEmbed"] = false
            root["publication"] = pub
        }
        let book = try PublishedBook(data: data, for: XCTUnwrap(PublishedComicLink(canonical)))
        let page = try XCTUnwrap(book.pages(in: "en").first { $0.number == 1 })
        XCTAssertTrue(page.isWithheld)
        XCTAssertNil(page.imageURL)
        XCTAssertTrue(page.narrationLines.isEmpty)
        let embed = try XCTUnwrap(PublishedComicLink(canonical + "/embed"))
        XCTAssertTrue(embed.isEmbed)
        XCTAssertThrowsError(try PublishedBook(data: data, for: embed))
    }

    func testABookThatIsHeldOpensAsEachLinkToItAsks() throws {
        let data = try bookFixture("bilingual-book")
        let plain = try PublishedBook(data: data, for: XCTUnwrap(PublishedComicLink(canonical)))
        XCTAssertEqual(plain.selectedLanguage, "en")
        let hindi = try XCTUnwrap(PublishedComicLink(canonical + "?p=2&lang=hi-IN"))
        let again = try XCTUnwrap(plain.opened(by: hindi))
        let fresh = try PublishedBook(data: data, for: hindi)
        XCTAssertEqual(again.selectedLanguage, "hi")
        XCTAssertEqual(again.preview, fresh.preview)
        let pages = again.pages(in: "hi")
        XCTAssertEqual(pages, fresh.pages(in: "hi"))
        XCTAssertEqual(again.initialPage(in: pages), fresh.initialPage(in: pages))
        XCTAssertEqual(again.webURL(page: 2, language: "hi"), fresh.webURL(page: 2, language: "hi"))

        let other = try XCTUnwrap(PublishedComicLink("https://comics.dreamstreamstudio.ai/c/AbCdEfGhIjKlMnOpQ"))
        XCTAssertNil(plain.opened(by: other), "Another comic is never opened with this one's pages.")
        let closed = try PublishedBook(data: bookFixture("bilingual-book") { root in
            var publication = root["publication"] as! [String: Any]
            publication["allowEmbed"] = false
            root["publication"] = publication
        }, for: XCTUnwrap(PublishedComicLink(canonical)))
        XCTAssertNil(closed.opened(by: try XCTUnwrap(PublishedComicLink(canonical + "/embed"))))
    }

    func testAPagesShapeIsTheCards() throws {
        func shape(_ aspect: String?) throws -> Double? {
            try PublishedBook(data: bookFixture("bilingual-book") { root in
                var publication = root["publication"] as! [String: Any]
                var card = publication["card"] as! [String: Any]
                card["aspect"] = aspect
                publication["card"] = card
                root["publication"] = publication
            }, for: XCTUnwrap(PublishedComicLink(canonical))).pageShape
        }
        XCTAssertEqual(try XCTUnwrap(try shape("2:3")), 2.0 / 3, accuracy: 0.0001)
        XCTAssertEqual(try XCTUnwrap(try shape("16:9")), 16.0 / 9, accuracy: 0.0001)
        XCTAssertEqual(try shape("1:20"), 1.0 / 3, "A strip still has a width that can be tapped.")
        for aspect in [nil, "", "2", "0:3", "a:b"] { XCTAssertNil(try shape(aspect)) }
    }

    private func response(_ status: Int, endpoint: URL) throws -> HTTPURLResponse {
        try XCTUnwrap(HTTPURLResponse(url: endpoint, statusCode: status, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "application/json; charset=utf-8"]))
    }
}
