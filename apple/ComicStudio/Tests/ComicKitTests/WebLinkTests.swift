import Foundation
import XCTest
@testable import ComicKit

final class WebLinkTests: XCTestCase {
    private func kind(_ url: String) -> WebLink.Kind {
        WebLink(URL(string: url)!).kind
    }

    func testTheComicsSiteAndItsComicRoutes() {
        XCTAssertEqual(kind("https://comics.dreamstreamstudio.ai/"), .comicsPage)
        XCTAssertEqual(kind("https://comics.dreamstreamstudio.ai"), .comicsPage)
        XCTAssertEqual(kind("https://Comics.DreamStreamStudio.AI/?view=dashboard"), .comicsPage)
        XCTAssertEqual(kind("https://comics.dreamstreamstudio.ai:443/auth/callback"), .comicsPage)
        XCTAssertEqual(kind("https://comics.dreamstreamstudio.ai/c"), .comicsPage)
        XCTAssertEqual(kind("https://comics.dreamstreamstudio.ai/c/"), .comicsPage)
        XCTAssertEqual(kind("https://comics.dreamstreamstudio.ai/share"), .comicsPage)
        XCTAssertEqual(kind("https://comics.dreamstreamstudio.ai/chat/c/x"), .comicsPage)
        XCTAssertEqual(kind("https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP"), .publishedComic)
        XCTAssertEqual(kind("https://comics.dreamstreamstudio.ai//c/x"), .publishedComic)
        XCTAssertEqual(kind("https://comics.dreamstreamstudio.ai/%63/x"), .publishedComic)
        XCTAssertEqual(kind("https://comics.dreamstreamstudio.ai/share/token"), .sharedComic)
        XCTAssertEqual(kind("https://comics.dreamstreamstudio.ai/SHARE/token/"), .sharedComic)
    }

    func testLookAlikesOfTheComicsSiteAreOtherSites() {
        XCTAssertEqual(kind("http://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP"), .otherWeb)
        XCTAssertEqual(kind("https://comics.dreamstreamstudio.ai:8443/"), .otherWeb)
        XCTAssertEqual(kind("https://comics.dreamstreamstudio.ai./"), .otherWeb)
        XCTAssertEqual(kind("https://reader@comics.dreamstreamstudio.ai/"), .otherWeb)
        XCTAssertEqual(kind("https://comics.dreamstreamstudio.ai.example.com/"), .otherWeb)
        XCTAssertEqual(kind("https://dreamstreamstudio.ai/models"), .otherWeb)
        XCTAssertFalse(WebLink.isComicsSite(URL(string: "https://comics.dreamstreamstudio.ai./")!))
        XCTAssertTrue(WebLink.isComicsSite(URL(string: "https://comics.dreamstreamstudio.ai/x?y#z")!))
    }

    func testTheReaderRouteIsTheOneTheLinkParserAccepts() {
        func route(_ path: String) -> Bool {
            WebLink(URL(string: "https://comics.dreamstreamstudio.ai" + path)!).isReaderRoute
        }
        XCTAssertTrue(route("/c/Ab3dEf6hIj9kLm2nP"))
        XCTAssertTrue(route("/c/Ab3dEf6hIj9kLm2nP/"))
        XCTAssertTrue(route("/c/Ab3dEf6hIj9kLm2nP?p=2&lang=hi"))
        XCTAssertTrue(route("/c/Ab3dEf6hIj9kLm2nP/embed"))
        XCTAssertTrue(route("/c/Ab3dEf6hIj9kLm2nP/embed/"))
        XCTAssertTrue(route("/c/Ab3dEf6hIj9kLm2nP/" + String(repeating: "a", count: 80)))
        XCTAssertFalse(route("/c/Ab3dEf6hIj9kLm2nP/" + String(repeating: "a", count: 81)))
        XCTAssertFalse(route("/c/Ab3dEf6hIj9kLm2n"))
        XCTAssertFalse(route("/c/Ab3dEf6hIj9kLm2nPq"))
        XCTAssertFalse(route("/c/Ab3dEf6hIj9kLm2nP/Embed"))
        XCTAssertFalse(route("/c/Ab3dEf6hIj9kLm2nP/embed/x"))
        XCTAssertFalse(route("/c/Ab3dEf6hIj9kLm2nP//"))
        XCTAssertFalse(route("/C/Ab3dEf6hIj9kLm2nP"))
        XCTAssertFalse(route("//c/Ab3dEf6hIj9kLm2nP"))
        XCTAssertFalse(route("/c/Ab3dEf6hIj9-Lm2nP"))
        XCTAssertFalse(WebLink(URL(string: "https://comics.dreamstreamstudio.ai/share/token")!).isReaderRoute)
        XCTAssertFalse(WebLink(URL(string: "https://example.com/c/Ab3dEf6hIj9kLm2nP")!).isReaderRoute)
    }

    func testOtherHostsAndSchemes() {
        XCTAssertEqual(kind("https://challenges.cloudflare.com/cdn-cgi/challenge-platform/x"), .turnstile)
        XCTAssertEqual(kind("http://challenges.cloudflare.com/x"), .otherWeb)
        XCTAssertEqual(kind("https://challenges.cloudflare.com:444/x"), .otherWeb)
        XCTAssertEqual(kind("https://accounts.google.com/o/oauth2/v2/auth"), .googleAccounts)
        XCTAssertEqual(kind("https://ACCOUNTS.google.com./signin"), .googleAccounts)
        XCTAssertEqual(kind("https://checkout.stripe.com/c/pay/x"), .billing)
        XCTAssertEqual(kind("https://example.com/"), .otherWeb)
        XCTAssertEqual(kind("http://example.com/"), .otherWeb)
        XCTAssertEqual(kind("mailto:help@example.com?subject=Top-up"), .mail)
        XCTAssertEqual(kind("Mailto:help@example.com"), .mail)
        XCTAssertEqual(kind("tel:+15555550100"), .phone)
        XCTAssertEqual(kind("sms:+15555550100"), .textMessage)
        XCTAssertEqual(kind("about:blank"), .blankFrame)
        XCTAssertEqual(kind("about:srcdoc"), .blankFrame)
        XCTAssertEqual(kind("about:blank#top"), .blankFrame)
        XCTAssertEqual(kind("about:config"), .unsupported)
        XCTAssertEqual(kind("blob:https://comics.dreamstreamstudio.ai/9b2f"), .inlineData)
        XCTAssertEqual(kind("data:text/plain,hi"), .inlineData)
        XCTAssertEqual(kind("javascript:void(0)"), .unsupported)
        XCTAssertEqual(kind("itms-apps://apps.apple.com/app/id1"), .unsupported)
        XCTAssertEqual(kind("ai.dreamstreamstudio.comicstudio://callback"), .unsupported)
        XCTAssertEqual(kind("ftp://example.com/file"), .unsupported)
        XCTAssertEqual(kind("https:///nohost"), .unsupported)
    }
}
