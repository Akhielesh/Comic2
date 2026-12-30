#if DEBUG
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import ComicKit

/// Gives a scripted answer bit by bit and keeps what was asked for.
private final class KeptStreams: EventStreamTransport, @unchecked Sendable {
    private let script: ScriptedTransport
    private let lock = NSLock()
    private var kept: [URLRequest] = []

    init(_ routes: [ScriptedTransport.Route]) throws {
        script = try ScriptedTransport(routes: routes, sleep: { _ in })
    }

    var requests: [URLRequest] {
        lock.lock(); defer { lock.unlock() }
        return kept
    }

    func open(_ request: URLRequest) async throws -> EventStream {
        keep(request)
        return try await script.open(request)
    }

    private func keep(_ request: URLRequest) {
        lock.lock(); defer { lock.unlock() }
        kept.append(request)
    }
}

private actor Heard {
    private(set) var news: [LiveWorkNews] = []
    func hear(_ one: LiveWorkNews) { news.append(one) }
}

final class LiveWorkTests: XCTestCase {
    private typealias Fixture = AccountFixture
    private let comicID = UUID(uuidString: AccountFixture.comicID)!
    private let path = "/api/comic/projects/\(AccountFixture.comicID)/stream"

    private func streams(_ steps: ScriptedTransport.Step...) throws -> KeptStreams {
        try KeptStreams([.init(method: "POST", host: DreamStreamHosts.apiHost, path: path, steps: steps)])
    }

    private func api(_ routes: ScriptedTransport.Route..., store: MemoryTokenStore) -> SignedInAPI {
        Fixture.api(KeptRequestsTransport(routes), store)
    }

    private func hear(_ streams: KeptStreams, _ api: SignedInAPI? = nil) async throws -> (LiveWorkEnd, [LiveWorkNews]) {
        let heard = Heard()
        let api = api ?? self.api(store: MemoryTokenStore(Fixture.tokens()))
        let end = try await api.hearWork(on: comicID, over: streams) { await heard.hear($0) }
        return (end, await heard.news)
    }

    // MARK: The request

    func testItOnlyListensAndGoesToTheApp() async throws {
        let streams = try streams(.stream([.init("event: done\ndata: {\"rev\":3}\n\n")]))
        let (end, _) = try await hear(streams)
        XCTAssertEqual(end, .settled)
        let sent = try XCTUnwrap(streams.requests.first)
        XCTAssertEqual(sent.url?.absoluteString, "https://dreamstreamstudio.ai" + path)
        XCTAssertEqual(sent.httpMethod, "POST")
        XCTAssertEqual(sent.sentJSON, ["kind": "attach"])
        XCTAssertEqual(sent.value(forHTTPHeaderField: "Accept"), "text/event-stream")
        XCTAssertEqual(sent.value(forHTTPHeaderField: "Authorization"), "Bearer \(Fixture.accessToken())")
        XCTAssertNil(sent.value(forHTTPHeaderField: "Origin"))
    }

    func testARefusedSessionIsRenewedOnce() async throws {
        let renewal = ScriptedTransport.Route(method: "POST", host: Fixture.service, path: Fixture.refreshRoute,
                                              steps: [.respond(200, json: Fixture.sessionJSON(name: "two"))])
        let streams = try streams(.respond(401), .stream([.init("event: done\ndata: {}\n\n")]))
        let (end, _) = try await hear(streams, api(renewal, store: MemoryTokenStore(Fixture.tokens())))
        XCTAssertEqual(end, .settled)
        XCTAssertEqual(streams.requests.map { $0.value(forHTTPHeaderField: "Authorization") },
                       ["Bearer \(Fixture.accessToken())", "Bearer \(Fixture.accessToken(name: "two"))"])

        let refused = try self.streams(.respond(401))
        let error = await thrown { try await self.hear(refused, self.api(renewal, store: MemoryTokenStore(Fixture.tokens()))) }
        XCTAssertEqual((error as? APIFailure)?.status, 401)
        XCTAssertEqual(refused.requests.count, 2, "Once, not for ever.")
    }

    func testNobodySignedInAsksForNothing() async throws {
        for store in [MemoryTokenStore(), MemoryTokenStore(Fixture.tokens(factors: [.init(id: "f")]))] {
            let streams = try streams(.respond(200))
            let error = await thrown { try await self.hear(streams, self.api(store: store)) }
            XCTAssertEqual(error as? AccountKeeper.Ending, .signedOut)
            XCTAssertEqual(streams.requests.count, 0)
        }
    }

    func testAnAnswerThatIsNoStream() async throws {
        let missing = await thrown { try await self.hear(self.streams(.respond(404, json: "{}"))) }
        XCTAssertEqual((missing as? APIFailure)?.status, 404)
        let waking = await thrown { try await self.hear(self.streams(.respond(503, headers: ["Retry-After": "4"]))) }
        XCTAssertEqual(waking.map(RequestOutcome.classify), .transient(retryAfter: 4))
        let page = await thrown {
            try await self.hear(self.streams(.respond(200, json: "<html>", headers: ["Content-Type": "text/html"])))
        }
        XCTAssertEqual(page.map(RequestOutcome.classify), .definite(status: nil, code: nil))
    }

    // MARK: The stream

    func testTheStreamUntilTheServerEndsIt() async throws {
        let streams = try streams(.stream([
            .init("event: hello\ndata: {\"type\":\"hello\",\"rev\":7,\"turnId\":\"attach_1\"}\n\n: keep-"),
            .init("alive\n\nevent: activity\ndata: {\"label\":\"Drawing page 3\"}\n\nevent: ops\nda", afterMs: 5),
            .init(#"ta: {"rev":8,"ops":[{"op":"render","target":{"kind":"page","id":"p3"},"patch":{"status":"ready","error":null}}]}"#),
            .init("\n\nevent: done\ndata: {\"rev\":8,\"spentUsd\":0}\n\nevent: ops\ndata: {\"rev\":9,\"ops\":[]}\n\n")
        ], ending: .stay))
        let (end, news) = try await hear(streams)
        XCTAssertEqual(end, .settled)
        XCTAssertEqual(news, [.joined(revision: 7), .changed(revision: 8, [.picture(.page("p3"), .drawn)])])
    }

    func testAnEndThatLeavesWorkRunningAsksAgain() async throws {
        let (end, _) = try await hear(streams(.stream([
            .init("event: done\ndata: {\"rev\":8,\"live\":{\"turn\":false,\"jobs\":[\"render\"]}}\n\n")
        ])))
        XCTAssertEqual(end, .goesOn)
        let (over, _) = try await hear(streams(.stream([.init("event: done\ndata: {\"rev\":8,\"live\":null}\n\n")])))
        XCTAssertEqual(over, .settled)
    }

    func testAStreamThatStopsWithoutItsEndWasCut() async throws {
        for ending in [ScriptedTransport.Ending.close, .cut] {
            let error = await thrown {
                try await self.hear(self.streams(.stream([.init("event: hello\ndata: {\"rev\":7}\n\nevent: done\nda")],
                                                         ending: ending)))
            }
            XCTAssertEqual((error as? URLError)?.code, .networkConnectionLost)
        }
    }

    func testClosingItEndsTheWait() async throws {
        let streams = try streams(.stream([.init("event: hello\ndata: {\"rev\":7}\n\n")], ending: .stay))
        let listening = Task { try await self.hear(streams) }
        while streams.requests.isEmpty { await Task.yield() }
        listening.cancel()
        let error = await thrown { try await listening.value }
        XCTAssertEqual(error.map(RequestOutcome.classify), .cancelled)
    }

    // MARK: What it says

    private func changes(_ ops: String) -> [LiveWorkNews.Change]? {
        let event = LiveWorkEvent(ServerSentEvent(name: "ops", data: Data("{\"rev\":2,\"ops\":[\(ops)]}".utf8)))
        guard case .news(.changed(2, let changes))? = event else { return nil }
        return changes
    }

    func testTheStandingOfAPicture() {
        func standing(_ status: String) -> [LiveWorkNews.Change]? {
            changes(#"{"op":"render","target":{"kind":"cover"},"patch":{"status":"\#(status)"}}"#)
        }
        XCTAssertEqual(standing("queued"), [.picture(.cover, .queued)])
        XCTAssertEqual(standing("rendering"), [.picture(.cover, .drawing)])
        XCTAssertEqual(standing("ready"), [.picture(.cover, .drawn)])
        XCTAssertEqual(standing("stale"), [.picture(.cover, .drawn)])
        XCTAssertEqual(standing("failed"), [.picture(.cover, .failed)])
        XCTAssertEqual(standing("none"), [.picture(.cover, .putBack)])
    }

    func testOnlyWhatCountsIsRead() {
        XCTAssertEqual(changes(#"{"op":"render","target":{"kind":"sheet","id":"c1"},"patch":{"status":"ready"}}"#), [])
        XCTAssertEqual(changes(#"{"op":"render","target":{"kind":"page","id":"p1"},"patch":{"seed":4}}"#), [])
        XCTAssertEqual(changes(#"{"op":"brief","patch":{"title":"A"}},{"op":"new kind"},7,null,{"op":"render","target":3}"#), [])
        XCTAssertNil(changes("}"), "What does not read says nothing.")
        XCTAssertNil(LiveWorkEvent(ServerSentEvent(name: "delta", data: Data("{}".utf8))))
        XCTAssertNil(LiveWorkEvent(ServerSentEvent(name: "hello", data: Data("{}".utf8))))
    }

    func testANewRunOfPictures() {
        let cards = #"[{"type":"notice","id":"n"},{"type":"renders","id":"card-2","label":"Drawing","# +
            #""targets":[{"kind":"page","id":"p1"},{"kind":"cover"},{"kind":"sheet","id":"c1"}]},"# +
            #"{"type":"renders","id":"card-3","targets":[{"kind":"sheet","id":"c1"}]}]"#
        let run = LiveWorkNews.Change.pictureRun(id: "card-2", pictures: [.page("p1"), .cover])
        XCTAssertEqual(changes(#"{"op":"message","msg":{"id":"m1","text":"…","cards":\#(cards)}}"#), [run])
        XCTAssertEqual(changes(#"{"op":"message_patch","id":"m1","patch":{"cards":\#(cards)}}"#), [run])
        XCTAssertEqual(changes(#"{"op":"message","msg":{"id":"m1","text":"…","cards":null}}"#), [])
    }

    func testARecordingAndItsEnd() {
        XCTAssertEqual(changes(#"{"op":"table_read","patch":{"lang":"en","clips":{"l1":{"ms":900}},"run":{"total":120,"done":32,"failed":2,"leaseUntil":1}}}"#),
                       [.recording(language: "en", done: 34, total: 120)])
        XCTAssertEqual(changes(#"{"op":"table_read","patch":{"lang":"en","clips":{"l1":{"ms":900},"l2":null},"run":null}}"#),
                       [.recordingEnded(language: "en", added: 1)])
        XCTAssertEqual(changes(#"{"op":"table_read","patch":{"cast":{"narrator":"v1"}}}"#), [], "A voice was chosen.")
        XCTAssertEqual(changes(#"{"op":"table_read","patch":{"lang":"en","clips":{"l1":null}}}"#), [], "A line was let go.")
    }
}
#endif
