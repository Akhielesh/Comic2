import XCTest
@testable import ComicKit

/// Every message of docs/ios/README.md § 3.1 and § 3.4 as the page sends it, and the shapes the app refuses.
final class StudioBridgeMessageTests: XCTestCase {
    private let comic = "0f8fad5b-d9cb-469f-a165-70867728950e"
    private let nonce = "3f1c2b7a-90de-4c55-8a11-5b6c7d8e9f00"

    private func read(_ type: String, _ fields: [String: Any] = [:]) -> StudioBridgeInbox {
        var body = fields
        body["v"] = 1
        body["id"] = "r1a"
        body["type"] = type
        return StudioBridgeInbox(body: body)
    }

    private func assertReads(_ type: String, _ fields: [String: Any] = [:], as message: StudioBridgeMessage,
                             line: UInt = #line) {
        XCTAssertEqual(read(type, fields), .request(id: "r1a", message: message), line: line)
        XCTAssertEqual(message.action.rawValue, type, line: line)
    }

    private func assertRefuses(_ type: String, _ fields: [String: Any] = [:], line: UInt = #line) {
        XCTAssertEqual(read(type, fields), .refused(id: "r1a"), line: line)
    }

    /// `fields` with one of them changed, or taken out.
    private func changing(_ fields: [String: Any], _ name: String, to value: Any?) -> [String: Any] {
        var changed = fields
        changed[name] = value
        return changed
    }

    // MARK: The envelope

    func testOnlyAWholeEnvelopeIsRead() {
        let good: [String: Any] = ["v": 1, "id": "r1", "type": "mic.request"]
        XCTAssertEqual(StudioBridgeInbox(body: good), .request(id: "r1", message: .requestMic))
        XCTAssertEqual(StudioBridgeInbox(body: changing(good, "extra", to: "ignored")),
                       .request(id: "r1", message: .requestMic))
        for (name, value) in [("v", nil), ("v", 2), ("v", "1"), ("v", true), ("v", 1.5), ("id", nil), ("id", 7),
                              ("id", ""), ("id", "r 1"), ("id", "r1\n"),
                              ("id", String(repeating: "r", count: 129))] as [(String, Any?)] {
            XCTAssertEqual(StudioBridgeInbox(body: changing(good, name, to: value)), .unreadable, "\(name)")
        }
        for body in ["mic.request", 1, NSNull(), [good]] as [Any] {
            XCTAssertEqual(StudioBridgeInbox(body: body), .unreadable)
        }
    }

    func testAnUnknownTypeIsAnsweredAndNotGuessed() {
        assertRefuses("files.read")
        assertRefuses("")
        XCTAssertEqual(StudioBridgeInbox(body: ["v": 1, "id": "r1"]), .refused(id: "r1"))
        XCTAssertEqual(StudioBridgeInbox(body: ["v": 1, "id": "r1", "type": 4]), .refused(id: "r1"))
    }

    func testAMessageFarTooLargeIsNotRead() {
        let text = String(repeating: "a", count: BridgeValue.largestMessage)
        XCTAssertEqual(read("share.open", ["title": text, "url": "https://comics.dreamstreamstudio.ai/"]), .unreadable)
    }

    // MARK: Version 1

    func testHello() {
        assertReads("bridge.hello", ["version": 2, "actions": ["bridge.hello", "media.pick", "nav.leave", "later.one"]],
                    as: .hello(StudioBridgeHello(version: 2, actions: [.hello, .pickMedia, .leave])))
        let good: [String: Any] = ["version": 1, "actions": ["bridge.hello"]]
        for (name, value) in [("version", nil), ("version", "2"), ("version", 0), ("version", 1.5), ("version", true),
                              ("actions", nil), ("actions", "bridge.hello"), ("actions", ["bridge.hello", 3])]
            as [(String, Any?)] {
            assertRefuses("bridge.hello", changing(good, name, to: value))
        }
    }

    func testHandoff() {
        for path in ["/", "/?view=dashboard", "/?view=gallery", "/?view=settings", "/?view=studio&id=" + comic] {
            assertReads("auth.handoff", ["sn": nonce, "path": path],
                        as: .handoff(StudioHandoffRequest(nonce: nonce, path: path)))
        }
        assertReads("auth.handoff", ["sn": nonce, "path": ""], as: .handoff(StudioHandoffRequest(nonce: nonce, path: "/")))
        for path in ["//example.com", "https://example.com/", "/?view=admin", "/c/harbor-lantern", "/?view=studio",
                     "/?view=studio&id=1", "/?view=dashboard#x", "/?view=dashboard&next=/", "/\n"] {
            assertRefuses("auth.handoff", ["sn": nonce, "path": path])
        }
        for sn in ["short", "has spaces in the nonce", String(repeating: "a", count: 65), ""] {
            assertRefuses("auth.handoff", ["sn": sn, "path": "/"])
        }
        assertRefuses("auth.handoff", ["sn": nonce])
        assertRefuses("auth.handoff", ["path": "/"])
        assertRefuses("auth.handoff", ["sn": 1234567890123456, "path": "/"])
    }

    func testMediaPick() {
        let good: [String: Any] = ["source": "library", "max": 20, "accept": ["image/jpeg", "image/png", "image/webp"]]
        assertReads("media.pick", good, as: .pickMedia(StudioMediaRequest(source: .library, max: 20)))
        assertReads("media.pick", changing(good, "source", to: "camera"),
                    as: .pickMedia(StudioMediaRequest(source: .camera, max: 20)))
        assertReads("media.pick", changing(good, "source", to: "pending"),
                    as: .pickMedia(StudioMediaRequest(source: .pending, max: 20)))
        for (name, value) in [("source", nil), ("source", "files"), ("source", 1), ("max", nil), ("max", 0), ("max", 21),
                              ("max", 1.5), ("max", "3"), ("max", true), ("accept", nil), ("accept", "image/jpeg"),
                              ("accept", ["image/png"]), ("accept", [String]()), ("accept", ["image/jpeg", 2])]
            as [(String, Any?)] {
            assertRefuses("media.pick", changing(good, name, to: value))
        }
    }

    func testAHandmadeBookCanAskForLargerPictures() {
        let book: [String: Any] = ["source": "camera", "max": 20, "accept": ["image/jpeg"], "longEdge": 3_072]
        assertReads("media.pick", book, as: .pickMedia(StudioMediaRequest(source: .camera, max: 20, longEdge: 3_072)))
        for (wish, edge) in [(100_000, 3_072), (3_073, 3_072), (1, 1_024), (2_500, 2_500)] {
            assertReads("media.pick", changing(book, "longEdge", to: wish),
                        as: .pickMedia(StudioMediaRequest(source: .camera, max: 20, longEdge: edge)))
        }
        for wish in [nil, "large", 0, 2_048.5, true] as [Any?] {
            assertReads("media.pick", changing(book, "longEdge", to: wish),
                        as: .pickMedia(StudioMediaRequest(source: .camera, max: 20)))
        }
    }

    func testManyLargePicturesGoOverSmaller() {
        let book = StudioMediaRequest(source: .camera, max: 20, longEdge: 3_072)
        XCTAssertEqual([0, 1, 8].map(book.longEdge(for:)), [3_072, 3_072, 3_072])
        XCTAssertEqual(book.longEdge(for: 12), 2_643)
        XCTAssertEqual(book.longEdge(for: 20), StudioMediaRequest.usualLongEdge)
        XCTAssertEqual(book.longEdge(for: 60), StudioMediaRequest.usualLongEdge, "Never below what every page gets.")
        for count in 9...20 {
            let edge = Double(book.longEdge(for: count))
            XCTAssertLessThanOrEqual(edge * edge * Double(count), 2_048 * 2_048 * 20, "\(count) pictures")
        }
        XCTAssertEqual(StudioMediaRequest(source: .library, max: 20).longEdge(for: 1), 2_048)
        XCTAssertEqual(StudioMediaRequest(source: .library, max: 20, longEdge: 1_500).longEdge(for: 20), 1_500)
    }

    func testPicturesThatTookLongerThanThePageWaitsAreLate() {
        XCTAssertFalse(StudioMediaRequest.isTooLate(after: .seconds(9 * 60)))
        XCTAssertTrue(StudioMediaRequest.isTooLate(after: .seconds(10 * 60 - 1)), "The answer still has to get there.")
        XCTAssertTrue(StudioMediaRequest.isTooLate(after: .seconds(60 * 60)))
    }

    func testMicContextAndHaptics() {
        assertReads("mic.request", as: .requestMic)
        assertReads("app.context", as: .context)
        assertReads("haptics.play", ["style": "selection"], as: .playHaptic(.selection))
        assertReads("haptics.play", ["style": "light"], as: .playHaptic(.light))
        assertReads("haptics.play", ["style": "medium"], as: .playHaptic(.medium))
        assertReads("haptics.play", ["style": "success"], as: .playHaptic(.success))
        assertReads("haptics.play", ["style": "drum-roll"], as: .playHaptic(nil))
        assertRefuses("haptics.play")
        assertRefuses("haptics.play", ["style": 1])
    }

    func testShare() throws {
        let link = "https://comics.dreamstreamstudio.ai/c/harbor-lantern-2"
        let url = try XCTUnwrap(URL(string: link))
        assertReads("share.open", ["title": " Harbor Lantern ", "url": link],
                    as: .share(StudioShareRequest(title: "Harbor Lantern", url: url, text: nil)))
        assertReads("share.open", ["title": "Harbor Lantern", "url": link, "text": "A comic for you"],
                    as: .share(StudioShareRequest(title: "Harbor Lantern", url: url, text: "A comic for you")))
        for address in ["http://comics.dreamstreamstudio.ai/c/x", "https://example.com/", "javascript:alert(1)", "",
                        "https://dreamstreamstudio.ai.example.com/", "https://notdreamstreamstudio.ai/",
                        "https://someone@comics.dreamstreamstudio.ai/", "https://comics.dreamstreamstudio.ai:8443/"] {
            assertRefuses("share.open", ["title": "Harbor Lantern", "url": address])
        }
        assertRefuses("share.open", ["url": link])
        assertRefuses("share.open", ["title": "Harbor Lantern"])
        assertRefuses("share.open", ["title": "Harbor Lantern", "url": link, "text": 5])
        guard case .request(_, .share(let long)) = read("share.open", [
            "title": String(repeating: "t", count: 900), "url": link, "text": String(repeating: "x", count: 9_000)
        ]) else { return XCTFail("A long title is shortened, not refused.") }
        XCTAssertEqual(long.title.count, 300)
        XCTAssertEqual(long.text?.count, 2_000)
    }

    // MARK: Version 2

    func testNavigation() {
        assertReads("nav.leave", as: .leave)
        assertReads("nav.account", as: .account)
        assertReads("nav.state", ["canGoBack": true, "modalOpen": false],
                    as: .navState(StudioNavState(canGoBack: true, modalOpen: false)))
        assertRefuses("nav.state", ["canGoBack": true])
        assertRefuses("nav.state", ["canGoBack": 1, "modalOpen": 0])
        assertRefuses("nav.state", ["canGoBack": "true", "modalOpen": false])
    }

    func testSignInAndNotifications() {
        assertReads("auth.required", ["path": "/?view=dashboard"], as: .signIn(path: "/?view=dashboard"))
        assertRefuses("auth.required")
        assertRefuses("auth.required", ["path": "https://example.com/"])
        assertReads("notify.ask", ["reason": "approved_run"], as: .askToNotify)
        assertRefuses("notify.ask")
        assertRefuses("notify.ask", ["reason": "marketing"])
    }

    func testRunState() throws {
        let good: [String: Any] = ["comicId": comic, "runId": "pages-1", "kind": "table_read", "state": "progress",
                                   "done": 3, "total": 8, "needsYou": false]
        let id = try XCTUnwrap(UUID(uuidString: comic))
        assertReads("run.state", good, as: .runState(StudioRun(comicID: id, runID: "pages-1", kind: .tableRead,
                                                               phase: .progress, done: 3, total: 8, needsYou: false)))
        assertReads("run.state", changing(changing(good, "done", to: 0), "total", to: 0),
                    as: .runState(StudioRun(comicID: id, runID: "pages-1", kind: .tableRead, phase: .progress, done: 0,
                                            total: 0, needsYou: false)))
        for (name, value) in [("comicId", nil), ("comicId", "12"), ("runId", nil), ("runId", ""), ("runId", "a b"),
                              ("kind", "video"), ("state", "failed"), ("done", 9), ("done", -1), ("done", 1.5),
                              ("done", "3"), ("total", nil), ("total", 100_001), ("needsYou", nil), ("needsYou", 0)]
            as [(String, Any?)] {
            assertRefuses("run.state", changing(good, name, to: value))
        }
    }

    func testReaderDictationAndAcknowledgement() throws {
        let id = try XCTUnwrap(UUID(uuidString: comic))
        assertReads("reader.open", ["comicId": comic, "mode": "read"],
                    as: .openReader(StudioReaderRequest(comicID: id, mode: .read, page: nil, language: nil)))
        assertReads("reader.open", ["comicId": comic, "mode": "tableRead", "page": 4, "lang": "pt-BR"],
                    as: .openReader(StudioReaderRequest(comicID: id, mode: .tableRead, page: 4, language: "pt-BR")))
        assertRefuses("reader.open", ["comicId": comic])
        assertRefuses("reader.open", ["comicId": comic, "mode": "read", "page": -1])
        assertRefuses("reader.open", ["comicId": comic, "mode": "read", "lang": "not a language"])
        for (language, isThere) in [(nil, true), ("en", true), ("hi-IN", true), ("ta", false)] as [(String?, Bool)] {
            let request = StudioReaderRequest(comicID: id, mode: .read, page: nil, language: language)
            XCTAssertEqual(request.hasEdition(in: ["en", "hi"]), isThere, language ?? "none")
        }
        assertReads("dictate", as: .dictate(language: nil))
        assertReads("dictate", ["lang": "en"], as: .dictate(language: "en"))
        assertRefuses("dictate", ["lang": 3])
        assertReads("media.ack", ["mediaId": "m-1"], as: .acknowledgeMedia(id: "m-1"))
        assertRefuses("media.ack")
        assertRefuses("media.ack", ["mediaId": "../held"])
    }
}
