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
