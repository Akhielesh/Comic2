import Foundation
import XCTest
@testable import ComicKit

/// What a link leads to, for the form that takes one and for links from outside (EXPERIENCE § 2.7).
final class IncomingLinkTests: XCTestCase {
    private static let hosts = ["comics.dreamstreamstudio.ai", "comic.dreamstreamstudio.ai", "dreamstreamstudio.ai",
                                "www.dreamstreamstudio.ai"]
    private let comic = "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP"
    private let id = "3f8e2a10-5b7c-4d21-9e64-0c1a2b3d4e5f"
    private let token = "0123456789abcdef0123456789abcdef"
    private var studio: String { "https://comics.dreamstreamstudio.ai/?view=studio&id=" + id }
    private var shared: String { "https://dreamstreamstudio.ai/share/" + token }

    private func sorted(_ address: String) -> IncomingLink { IncomingLink(address: address) }

    /// The address a read-only link opens in the browser.
    private func opened(_ address: String) -> String? {
        guard case .shared(let url) = sorted(address) else { return nil }
        return url.value.absoluteString
    }

    func testAComicsLinkIsKnownOnEachOfItsHosts() {
        for host in Self.hosts {
            for rest in ["", "/", "/spice-run", "/embed", "?p=3&lang=hi", "/spice-run/?p=0&lang=zh-Hans#top"] {
                XCTAssertEqual(sorted("https://\(host)/c/Ab3dEf6hIj9kLm2nP" + rest), .comic, host + rest)
            }
        }
        XCTAssertEqual(sorted("  HTTPS://Comics.DreamStreamStudio.ai:443/c/Ab3dEf6hIj9kLm2nP\n"), .comic)
    }

    func testAStudioLinkKeepsItsComicAndItsStep() throws {
        let uuid = try XCTUnwrap(UUID(uuidString: id))
        for host in Self.hosts {
            XCTAssertEqual(sorted("https://\(host)/?view=studio&id=\(id)"), .studio(.comic(uuid)), host)
        }
        XCTAssertEqual(sorted(studio + "&task=pages"), .studio(.comic(uuid, task: .pages)))
        XCTAssertEqual(sorted(studio + "&task=buy&code=abc#access_token=x"), .studio(.comic(uuid)),
                       "nothing else of an address goes along")
        XCTAssertEqual(sorted("https://comics.dreamstreamstudio.ai?id=\(id.uppercased())&view=comicstudio&task=cast"),
                       .studio(.comic(uuid, task: .cast)), "the web's other name for the same place")
        for address in ["?view=studio", "?view=studio&id=", "?view=studio&id=12", "?view=studio&id=\(id)&id=\(id)",
                        "studio?view=studio&id=\(id)", "?view=read&id=\(id)"] {
            XCTAssertEqual(sorted("https://comics.dreamstreamstudio.ai/" + address), .other, address)
        }
    }

    func testMyComicsIsTheTabWhateverElseItsAddressSays() {
        for host in Self.hosts { XCTAssertEqual(sorted("https://\(host)/?view=dashboard"), .myComics, host) }
        XCTAssertEqual(sorted("https://comics.dreamstreamstudio.ai/?view=dashboard&starter=last-tram#idea=A%20fox"),
                       .myComics)
    }

    func testAReadOnlyLinkIsKnownOnTheSameHosts() {
        for host in Self.hosts {
            XCTAssertEqual(opened("https://\(host)/share/" + token), "https://\(host)/share/" + token, host)
        }
        XCTAssertEqual(opened(shared + "/?utm=x#top"), shared, "the browser gets the link alone")
        for path in ["/share", "/share/", "/share//", "/share/a/b", "/shared/" + token] {
            XCTAssertEqual(sorted("https://dreamstreamstudio.ai" + path), .other, path)
        }
    }

    func testAnythingElseIsNoLinkOfOurs() {
        for address in [
            "", "   ", "not-a-comic", "Ab3dEf6hIj9kLm2nP", "comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP",
            "https://", "mailto:mira@example.com", "javascript:alert(1)", "file:///c/Ab3dEf6hIj9kLm2nP",
            // Pages of ours that are none of the four.
            "https://comics.dreamstreamstudio.ai", "https://comics.dreamstreamstudio.ai/", "https://dreamstreamstudio.ai/",
            "https://comics.dreamstreamstudio.ai/?view=settings", "https://comics.dreamstreamstudio.ai/?view=gallery",
            "https://comics.dreamstreamstudio.ai/library", "https://dreamstreamstudio.ai/models",
            "https://comics.dreamstreamstudio.ai/auth/callback?token_hash=a&type=magiclink",
            "https://comics.dreamstreamstudio.ai/c/short"
        ] { XCTAssertEqual(sorted(address), .other, address) }
    }

    /// Each kind of link, at an address that is only nearly ours.
    func testAnAddressThatOnlyLooksLikeOursIsNone() {
        for rest in ["/c/Ab3dEf6hIj9kLm2nP", "/?view=studio&id=" + id, "/?view=dashboard", "/share/" + token] {
            for origin in [
                "http://comics.dreamstreamstudio.ai", "https://comics.dreamstreamstudio.ai:8443",
                "https://comics.dreamstreamstudio.ai:80", "https://mira@comics.dreamstreamstudio.ai",
                "https://mira:pass@comics.dreamstreamstudio.ai", "https://comics.dreamstreamstudio.ai.",
                "https://dreamstreamstudio.ai.example.com", "https://comics-dreamstreamstudio.ai",
                "https://xdreamstreamstudio.ai", "https://atlas.dreamstreamstudio.ai", "https://dreamstreamstudio.aí",
                "https://dreamstreamstudio.ai@example.com", "https://example.com/https://comics.dreamstreamstudio.ai"
            ] { XCTAssertEqual(sorted(origin + rest), .other, origin + rest) }
        }
    }

    // MARK: Pasted words

    func testWordsAroundALinkAreTakenOff() {
        func field(_ text: String) -> String { IncomingLink.field(pasting: text) }
        XCTAssertEqual(field(comic + "?p=2&lang=hi"), comic + "?p=2&lang=hi")
        XCTAssertEqual(field("Read “The Lantern”:\n\(comic)?p=2. See https://example.test/c/x"), comic + "?p=2")
        XCTAssertEqual(field("<\(comic)>"), comic)
        XCTAssertEqual(field("My page is ready (\(studio)&task=pages)!"), studio + "&task=pages")
        XCTAssertEqual(field("“\(shared)”"), shared)
        XCTAssertEqual(field(" no\nlink here "), "no link here")
        XCTAssertEqual(field(String(repeating: "a", count: 9000)).count, 600)
        XCTAssertEqual(field(""), "")
    }

    func testAComicComesBeforeAnyOtherLinkInAText() {
        let mine = "https://comics.dreamstreamstudio.ai/?view=dashboard"
        XCTAssertEqual(IncomingLink.field(pasting: "\(studio) and \(shared), or just \(comic)."), comic)
        XCTAssertEqual(IncomingLink.field(pasting: "\(mine) then \(studio)"), mine, "otherwise the first one")
        XCTAssertEqual(IncomingLink.field(pasting: "\(shared) then \(mine)"), shared)
    }

    func testAPastedComicOpensAtOnceAndATypedOneWaits() {
        XCTAssertTrue(sorted(comic).opensAtOnce(.pasted))
        XCTAssertTrue(sorted(IncomingLink.field(pasting: "Look: \(comic)?p=4")).opensAtOnce(.pasted))
        XCTAssertFalse(sorted(comic).opensAtOnce(.typed))
        for address in [studio, "https://comics.dreamstreamstudio.ai/?view=dashboard", shared, "nothing", ""] {
            XCTAssertFalse(sorted(address).opensAtOnce(.pasted), "leaving for elsewhere is a choice of its own")
            XCTAssertFalse(sorted(address).opensAtOnce(.typed))
        }
    }

    // MARK: In the search field

    private static let wrong = "That isn’t a DreamStream comic link. Copy it again from the comic’s Share button."

    /// Nothing of an address may reach the catalog, Recent or the words a window keeps: all three take `words`.
    private func assertIsAddress(_ text: String, _ link: IncomingLink, _ message: String = "", line: UInt = #line) {
        let entry = SearchEntry(text)
        XCTAssertEqual(entry.words, "", message, line: line)
        XCTAssertEqual(entry.link, link, message, line: line)
        XCTAssertEqual(entry.address == nil, link == .other, message, line: line)
        XCTAssertEqual(entry.row(isOffline: false, isKept: false) == nil, link == .other, message, line: line)
    }

    func testALinkInTheSearchFieldIsNeverSearchedFor() throws {
        let uuid = try XCTUnwrap(UUID(uuidString: id))
        assertIsAddress(comic, .comic)
        assertIsAddress("  \(comic)?p=3&lang=hi\n", .comic)
        assertIsAddress(studio, .studio(.comic(uuid)))
        assertIsAddress("https://dreamstreamstudio.ai/?view=dashboard", .myComics)
        assertIsAddress(shared, .shared(Redacted(try XCTUnwrap(URL(string: shared)))))
        // A comic's link comes before any other, as in the form.
        assertIsAddress("\(shared) \(comic)", .comic)
    }

    func testALinkAmongOtherWordsIsTakenOutOfThem() {
        let entry = SearchEntry("Read “The Lantern”:\n\(comic)?p=2. It is short")
        XCTAssertEqual(entry.words, "")
        XCTAssertEqual(entry.link, .comic)
        XCTAssertEqual(entry.address?.value, comic + "?p=2")
        XCTAssertEqual(SearchEntry(shared + "/?utm=x").address?.value, shared + "/?utm=x")
        // The words searched for stop at 80 letters, which may be before the address, or in the middle of it.
        let long = String(repeating: "fox ", count: 25)
        assertIsAddress(long + comic, .comic)
        assertIsAddress(long.prefix(72) + comic, .comic)
        assertIsAddress("fox" + comic, .other, "with no space before it")
        assertIsAddress(long + "https://example.com/c/Ab3dEf6hIj9kLm2nP", .other)
    }

    func testALinkStillBeingTypedIsNotSearchedFor() {
        for address in [comic + "?p=12&lang=hi", studio, shared] {
            for end in address.indices where address[..<end].count >= "https://".count {
                let entry = SearchEntry(String(address[..<end]))
                XCTAssertEqual(entry.words, "", String(address[..<end]))
                XCTAssertNotNil(entry.link, String(address[..<end]))
            }
        }
        // What comes before that is no address yet, and says nothing about anybody's comic.
        XCTAssertEqual(SearchEntry("https:/").words, "https:/")
        XCTAssertNil(SearchEntry("https:/").link)
        assertIsAddress(comic.dropLast() + "", .other, "one letter is missing")
        assertIsAddress(comic + "x", .other, "one letter too many")
    }

    func testAnyAddressStaysOutOfTheSearch() {
        for address in [
            // Our own front page and pages, a foreign one, and ours without its beginning.
            "https://comics.dreamstreamstudio.ai", "https://dreamstreamstudio.ai/", "https://dreamstreamstudio.ai/models",
            "https://example.com/c/Ab3dEf6hIj9kLm2nP", "http://example.com", "HTTPS://EXAMPLE.COM", "http://", "https://",
            "comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP", "DreamStreamStudio.ai/share/" + token,
            "//www.dreamstreamstudio.ai/share/" + token, "atlas.dreamstreamstudio.ai", "http://" + comic.dropFirst(8),
            "see comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP", "https:// " + comic.dropFirst(8),
            "ｈｔｔｐｓ：／／example.com", "https%3A%2F%2Fdreamstreamstudio.ai%2Fshare%2F" + token
        ] { assertIsAddress(address, .other, address) }
    }

    func testATitleIsSearchedForAsBefore() {
        for title in ["Fox", "Day/Night", "1/2 Moon", "Comic: The Beginning", "http", "https", "://", "Dream Stream",
                      "DreamStream Studio", "c/Ab3dEf6hIj9kLm2nP", "www.moon", "Moon.ai", "Café  noir "] {
            let entry = SearchEntry(title)
            XCTAssertEqual(entry.words, LibrarySearch.tidy(title), title)
            XCTAssertNil(entry.link, title)
            XCTAssertNil(entry.address, title)
            XCTAssertNil(entry.row(isOffline: true, isKept: false), title)
            XCTAssertNil(entry.trouble(isLeft: true), title)
        }
        XCTAssertEqual(SearchEntry(" \n").words, "")
        XCTAssertNil(SearchEntry("").link)
    }

    func testTheRowSaysWhatALinkOpens() {
        func row(_ text: String, isOffline: Bool = false, isKept: Bool = false) -> [String?] {
            let row = SearchEntry(text).row(isOffline: isOffline, isKept: isKept)
            return [row?.title, row?.facts]
        }
        let mine = "https://dreamstreamstudio.ai/?view=dashboard"
        XCTAssertEqual(row(comic), ["Open this comic", nil])
        XCTAssertEqual(row(studio), ["Open in the studio", "This link opens a comic in the studio."])
        XCTAssertEqual(row(mine), ["Open My comics", "This link opens My comics."])
        XCTAssertEqual(row(shared), ["Open in browser", "This is a read-only link. It opens in your browser."])
        XCTAssertEqual(row(comic, isOffline: true), ["Open this comic", "Needs a connection"])
        XCTAssertEqual(row(comic, isOffline: true, isKept: true), ["Open this comic", nil])
        XCTAssertEqual(row(studio, isOffline: true), ["Open in the studio", "Needs a connection"])
        XCTAssertEqual(row(shared, isOffline: true), ["Open in browser", "Needs a connection"])
        XCTAssertEqual(row(mine, isOffline: true), ["Open My comics", "This link opens My comics."])
    }

    func testAnAddressThatLeadsNowhereSaysSoAsInTheForm() {
        func trouble(_ text: String, isLeft: Bool = false) -> String? { SearchEntry(text).trouble(isLeft: isLeft) }
        XCTAssertNil(trouble("http://"))
        XCTAssertEqual(trouble("http://", isLeft: true), Self.wrong)
        XCTAssertEqual(trouble("https://"), Self.wrong)
        XCTAssertEqual(trouble("https://example.com"), Self.wrong)
        XCTAssertEqual(trouble("https://comics.dreamstreamstudio.ai/"), Self.wrong)
        for link in [comic, studio, shared] { XCTAssertNil(trouble(link, isLeft: true)) }
    }

    /// A failed check, a print and a dump of the search show neither an address nor the words.
    func testNoSearchIsPrinted() {
        let texts = [comic, studio, shared, String(shared.dropLast(4)), "Look: \(comic)",
                     "comics.dreamstreamstudio.ai/share/" + token, "https://example.com/" + token, "Moonlight " + token]
        for entry in texts.map(SearchEntry.init) {
            var dumped = ""
            dump(entry, to: &dumped)
            var dumpedInside = ""
            dump(["entry": Optional(entry)], to: &dumpedInside)
            for text in ["\(entry)", String(reflecting: entry), String(describing: Optional(entry)), "\([entry])", dumped,
                         dumpedInside, entry.address.map { "\($0)" } ?? "", entry.trouble(isLeft: true) ?? "",
                         entry.row(isOffline: false, isKept: false).map { "\($0)" } ?? ""] {
                for secret in [token, String(token.prefix(20)), id, "Ab3dEf6hIj9kLm2nP", "http", "Moonlight"] {
                    XCTAssertFalse(text.contains(secret), text)
                }
            }
        }
    }

    // MARK: A comic in the studio

    func testOnlyAClearNoKeepsTheStudioClosed() {
        func step(isSignedIn: Bool = true, isInMyComics: Bool = false, _ answer: OwnComicOutcome? = nil) -> StudioLinkStep {
            StudioLinkStep(isSignedIn: isSignedIn, isInMyComics: isInMyComics, answer: answer)
        }
        XCTAssertEqual(step(isSignedIn: false), .signIn)
        XCTAssertEqual(step(isSignedIn: false, isInMyComics: true), .signIn, "a list kept from before opens nothing")
        XCTAssertEqual(step(isInMyComics: true), .openStudio, "a comic of theirs asks nobody")
        XCTAssertEqual(step(), .ask)
        for answer in OwnComicOutcome.allCases {
            XCTAssertEqual(step(answer), answer == .notFound ? .sayNotInAccount : .openStudio, "\(answer)")
        }
    }

    // MARK: Words

    func testTheFormSaysWhatEachLinkOpens() {
        func words(_ address: String) -> [String?] { [sorted(address).sentence, sorted(address).button] }
        XCTAssertEqual(words(comic), [nil, "Open comic"])
        XCTAssertEqual(words(studio), ["This link opens a comic in the studio.", "Open in the studio"])
        XCTAssertEqual(words("https://comics.dreamstreamstudio.ai/?view=dashboard"),
                       ["This link opens My comics.", "Open My comics"])
        XCTAssertEqual(words(shared), ["This is a read-only link. It opens in your browser.", "Open in browser"])
        XCTAssertEqual(words("https://example.com"),
                       ["That isn’t a DreamStream comic link. Copy it again from the comic’s Share button.", "Open comic"])
    }

    func testALinkStillBeingTypedIsNotCalledWrong() {
        func isSaid(_ input: String, isLeft: Bool = false) -> Bool { sorted(input).isSaid(of: input, isLeft: isLeft) }
        XCTAssertFalse(isSaid("https:/"))
        XCTAssertTrue(isSaid("https:/", isLeft: true))
        XCTAssertTrue(isSaid("not-a-comic"))
        XCTAssertFalse(isSaid("", isLeft: true))
        XCTAssertFalse(isSaid(comic, isLeft: true))
        XCTAssertTrue(isSaid(studio))
        XCTAssertTrue(isSaid(shared))
    }

    /// An address is a key, so no print, no dump and no failed check may show one.
    func testNoLinkIsPrinted() {
        for address in [shared, studio, comic] {
            let link = sorted(address)
            var dumped = ""
            dump(link, to: &dumped)
            var dumpedInside = ""
            dump(["link": Optional(link)], to: &dumpedInside)
            for text in ["\(link)", String(reflecting: link), String(describing: Optional(link)), "\([link])", dumped,
                         dumpedInside, link.sentence ?? "", link.button] {
                for secret in [token, id, "Ab3dEf6hIj9kLm2nP", "http"] {
                    XCTAssertFalse(text.contains(secret), text)
                }
            }
        }
    }
}
