#if DEBUG
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import ComicKit

/// Blocking a comic's creator: what the account's list may say, what is sent, and what is true after an answer or none.
final class BlockedCreatorsTests: XCTestCase {
    private typealias Fixture = AccountFixture
    private typealias Samples = LibrarySamples
    private let spice = Samples.slug(1)
    private let market = Samples.slug(2)
    private let tide = Samples.slug(3)

    private var spiceJSON: String { #"[{"id":"b1","title":"Spice Market","slugs":["\#(spice)","\#(market)"]}]"# }
    private var spiceEntry: BlockedCreators.Entry { .init(id: "b1", title: "Spice Market", slugs: [spice, market]) }

    private func list(_ json: String) throws -> BlockedCreators { try BlockedCreators(answer: Data(json.utf8)) }

    // MARK: The list

    func testAnOddEntryCostsNoneOfTheOthers() throws {
        let known = try list("""
        [{"id":"b1","title":" Spice\\n Market ","slugs":["\(spice)","short","../\(spice)",7,null,"\(market)"]},
         {"title":"Nameless","slugs":["\(tide)"]}, {"id":"../b2","title":"Odd","slugs":[]}, 7, null,
         {"id":"b1","title":"Twice","slugs":["\(tide)"]}, {"id":4,"slugs":"none"}]
        """)
        XCTAssertEqual(known.entries, [spiceEntry, .init(id: "4", title: "", slugs: [])])
        XCTAssertEqual(known.ids, [spice, market])
        XCTAssertEqual(known.entries.map(\.name), ["The creator of Spice Market", "The creator of a comic"])
        XCTAssertEqual(known.entry(over: market)?.id, "b1")
        XCTAssertNil(known.entry(over: tide))
        XCTAssertEqual(try list("[]"), BlockedCreators())
        XCTAssertEqual(try list("null"), BlockedCreators())
        for bad in ["", "{}", #"{"entries":[]}"#, "<html>"] { XCTAssertThrowsError(try list(bad), bad) }
    }

    /// The service promises never to say who it is. Should it ever, the app has no place for it.
    func testWhoTheCreatorIsIsNeitherReadNorKeptNorShown() throws {
        let known = try list("""
        [{"id":"b1","title":"Spice Market","slugs":["\(spice)"],"creator":"Ravi Example","user_id":"\(Fixture.userID)",
          "blocked_user_id":"\(Fixture.userID)","username":"ravi_example","email":"ravi@example.com",
          "unlisted":["\(tide)"]}]
        """)
        let entry = try XCTUnwrap(known.entries.first)
        XCTAssertEqual(Mirror(reflecting: entry).children.compactMap(\.label), ["id", "title", "slugs"])
        let file = file()
        file.write(known, for: "mira")
        let kept = String(describing: file.read(for: "mira")) + entry.name
        for secret in ["Ravi", "ravi", Fixture.userID, tide] { XCTAssertFalse(kept.contains(secret), secret) }
    }

    func testBlockedAndHiddenComicsAreLeftOutTogether() throws {
        var hidden = HiddenComics()
        hidden.hide(.init(id: spice, title: "Spice Market"))
        hidden.hide(.init(id: tide, title: "A Quiet Tide"))
        var blocking = CreatorBlocking()
        XCTAssertEqual(hidden.ids(with: blocking), [spice, tide])
        blocking.took(try list(spiceJSON))
        XCTAssertEqual(hidden.ids(with: blocking), [spice, market, tide])
        blocking.took(try list("[]"))
        XCTAssertEqual(hidden.ids(with: blocking), [spice, tide], "What was hidden by hand stays hidden.")
    }

    func testNoListTakesAStudioOriginalAway() throws {
        let known = try list(#"[{"id":"b1","title":"Spice Market","slugs":["DSOriginalFox0001","\#(spice)"]}]"#)
        XCTAssertEqual(known.ids, [spice])
        XCTAssertNil(known.entry(over: "DSOriginalFox0001"))
    }

    // MARK: What is offered

    func testNothingIsOfferedBeforeTheServerSaysItCan() throws {
        func offer(_ blocking: CreatorBlocking, signedIn: Bool = true, own: Bool = false, slug: String? = nil) -> BlockOffer? {
            blocking.offer(for: slug ?? spice, isSignedIn: signedIn, isOwn: own)
        }
        var blocking = CreatorBlocking()
        XCTAssertNil(offer(blocking))
        XCTAssertNil(offer(blocking, signedIn: false))
        XCTAssertFalse(blocking.hasPage)

        blocking.took(BlockedCreators())
        XCTAssertEqual(offer(blocking), .block)
        XCTAssertEqual(offer(blocking, signedIn: false), .signIn)
        XCTAssertNil(offer(blocking, own: true), "Nobody blocks themselves.")
        XCTAssertNil(offer(blocking, slug: "DSOriginalFox0001"))
        XCTAssertTrue(blocking.hasPage)

        blocking.took(try list(spiceJSON))
        XCTAssertEqual(offer(blocking), .unblock(spiceEntry))
        XCTAssertEqual(offer(blocking, slug: tide), .block)
    }

    func testAMissingFunctionOffersNothingAndAnyOtherFailureKeepsWhatWasKnown() throws {
        var blocking = CreatorBlocking()
        blocking.took(try list(spiceJSON))
        for error in [APIFailure(status: 500), APIFailure(status: 503), URLError(.timedOut),
                      BlockedCreators.Unreadable()] as [any Error] {
            blocking.missed(error)
            XCTAssertTrue(blocking.isOffered, "\(error)")
        }
        blocking.missed(APIFailure(status: 404, code: "PGRST202"))
        XCTAssertFalse(blocking.isOffered)
        XCTAssertEqual(blocking.ids, [spice, market], "Whom the person blocked stays away.")
        XCTAssertTrue(blocking.hasPage)

        var unknown = CreatorBlocking()
        unknown.missed(APIFailure(status: 503))
        XCTAssertFalse(unknown.isOffered)
        XCTAssertNil(unknown.list)
    }

    func testSignedOutTheServerIsOnlyAskedWhetherItCan() async throws {
        func answer(_ step: ScriptedTransport.Step) async throws -> Bool? {
            let transport = KeptRequestsTransport([route("comic_blocked_creators", step)])
            let answer = try await CreatorBlocking.isOffered(over: transport)
            let sent = try XCTUnwrap(transport.requests.first)
            XCTAssertEqual(sent.httpMethod, "POST")
            XCTAssertEqual(sent.sentJSON, [:])
            XCTAssertEqual(sent.value(forHTTPHeaderField: "Authorization"), "Bearer " + ComicCatalogAPI.anonymousKey)
            return answer
        }
        let refused = try await answer(.respond(401, json: #"{"code":"42501","message":"permission denied"}"#))
        XCTAssertEqual(refused, true)
        let empty = try await answer(.respond(200, json: "[]"))
        XCTAssertEqual(empty, true)
        let missing = try await answer(.respond(404, json: #"{"code":"PGRST202","message":"no such function"}"#))
        XCTAssertEqual(missing, false)
        for step in [ScriptedTransport.Step.respond(503), .respond(401, json: #"{"code":"PGRST301","message":"JWT"}"#),
                     .respond(429)] {
            let unclear = try await answer(step)
            XCTAssertNil(unclear)
        }
    }

    // MARK: Blocking and unblocking

    private func route(_ function: String, _ steps: ScriptedTransport.Step...) -> ScriptedTransport.Route {
        .init(method: "POST", host: Fixture.service, path: "/rest/v1/rpc/" + function, steps: steps)
    }

    private func change(_ wish: BlockWish, in blocking: CreatorBlocking = .init(isOffered: true),
                        over transport: KeptRequestsTransport) async throws -> (blocking: CreatorBlocking, outcome: BlockOutcome) {
        try await Fixture.api(transport, MemoryTokenStore(Fixture.tokens())).change(wish, in: blocking, for: Fixture.userID)
    }

    private func functions(_ transport: KeptRequestsTransport) -> [String?] {
        transport.requests.map { $0.url?.lastPathComponent }
    }

    private var block: BlockWish { .block(slug: spice, title: "Spice Market") }

    func testABlockSendsOnlyTheComicAndThenReadsTheList() async throws {
        let transport = KeptRequestsTransport([route("comic_block_creator", .respond(204)),
                                               route("comic_blocked_creators", .respond(200, json: spiceJSON))])
        let (blocking, outcome) = try await change(block, over: transport)
        XCTAssertEqual(outcome, .done)
        XCTAssertEqual(blocking.list?.entries, [spiceEntry])
        XCTAssertEqual(functions(transport), ["comic_block_creator", "comic_blocked_creators"])
        XCTAssertEqual(transport.requests.map(\.sentJSON), [["p_slug": spice], [:]])
        XCTAssertEqual(transport.requests.first?.value(forHTTPHeaderField: "Authorization"),
                       "Bearer \(Fixture.accessToken())")
        XCTAssertNil(BlockWords.problem(outcome, with: block))
    }

    func testAnUnblockSendsOnlyTheBlocksOwnName() async throws {
        let transport = KeptRequestsTransport([route("comic_unblock_creator", .respond(200, json: "true")),
                                               route("comic_blocked_creators", .respond(200, json: "[]"))])
        let before = CreatorBlocking(isOffered: true, list: BlockedCreators([spiceEntry]))
        let (blocking, outcome) = try await change(.unblock(spiceEntry), in: before, over: transport)
        XCTAssertEqual(outcome, .done)
        XCTAssertEqual(blocking.ids, [])
        XCTAssertEqual(transport.requests.map(\.sentJSON), [["p_id": "b1"], [:]])
    }

    func testAnUnclearAnswerIsNotAskedForAgainAndTheListDecides() async throws {
        for step in [ScriptedTransport.Step.fail(.timedOut), .fail(.networkConnectionLost), .respond(502)] {
            let done = KeptRequestsTransport([route("comic_block_creator", step),
                                              route("comic_blocked_creators", .respond(200, json: spiceJSON))])
            let (blocking, outcome) = try await change(block, over: done)
            XCTAssertEqual(outcome, .done, "The list has it, so it arrived.")
            XCTAssertEqual(blocking.ids, [spice, market])
            XCTAssertEqual(functions(done), ["comic_block_creator", "comic_blocked_creators"])

            let not = KeptRequestsTransport([route("comic_block_creator", step),
                                             route("comic_blocked_creators", .respond(200, json: "[]"))])
            let (unchanged, answer) = try await change(block, over: not)
            XCTAssertEqual(answer, .failed)
            XCTAssertEqual(unchanged.ids, [])
            XCTAssertEqual(functions(not).filter { $0 == "comic_block_creator" }.count, 1)
        }
        XCTAssertEqual(BlockWords.problem(.failed, with: block), "That didn’t go through. Try again.")
    }

    func testARefusedBlockHidesNothing() async throws {
        let transport = KeptRequestsTransport([route("comic_block_creator", .respond(400, json: #"{"code":"P0001"}"#)),
                                               route("comic_blocked_creators", .respond(200, json: "[]"))])
        let (blocking, outcome) = try await change(block, over: transport)
        XCTAssertEqual(outcome, .failed)
        XCTAssertEqual(blocking, CreatorBlocking(isOffered: true, list: BlockedCreators()))

        let gone = KeptRequestsTransport([])
        let (without, answer) = try await change(block, over: gone)
        XCTAssertEqual(answer, .failed)
        XCTAssertFalse(without.isOffered, "The server cannot do it any more, so the menus stop offering it.")
    }

    /// The person's own comic, before My comics has been read, or one that is not public any more.
    func testACreatorWhoCannotBeBlockedIsNotToBeTriedAgain() async throws {
        let refusal = #"{"code":"22023","message":"The creator of this comic cannot be blocked."}"#
        let transport = KeptRequestsTransport([route("comic_block_creator", .respond(400, json: refusal))])
        let before = CreatorBlocking(isOffered: true, list: BlockedCreators([spiceEntry]))
        let (blocking, outcome) = try await change(.block(slug: tide, title: "A Quiet Tide"), in: before, over: transport)
        XCTAssertEqual(outcome, .refused)
        XCTAssertEqual(blocking, before)
        XCTAssertEqual(functions(transport), ["comic_block_creator"])
        XCTAssertEqual(BlockWords.problem(outcome, with: block), "You can’t block the creator of this comic.")
    }

    func testWithoutAConnectionNothingIsSentAndNothingChanges() async throws {
        let transport = KeptRequestsTransport([route("comic_block_creator", .fail(.notConnectedToInternet))])
        let before = CreatorBlocking(isOffered: true, list: BlockedCreators())
        let (blocking, outcome) = try await change(block, in: before, over: transport)
        XCTAssertEqual(outcome, .needsConnection)
        XCTAssertEqual(blocking, before)
        XCTAssertEqual(transport.requests.count, 1)
        XCTAssertEqual(BlockWords.problem(outcome, with: block), "Blocking needs a connection.")
        XCTAssertEqual(BlockWords.problem(outcome, with: .unblock(spiceEntry)), "Unblocking needs a connection.")
    }

    /// The server took the block and the list did not come: the comic leaves, and Undo finds the block by the comic.
    func testABlockWithoutItsListCanStillBeUndone() async throws {
        let transport = KeptRequestsTransport([route("comic_block_creator", .respond(200, json: "null")),
                                               route("comic_unblock_creator", .respond(204)),
                                               route("comic_blocked_creators", .respond(503),
                                                     .respond(200, json: spiceJSON), .respond(200, json: "[]"))])
        let (blocking, outcome) = try await change(block, over: transport)
        XCTAssertEqual(outcome, .done)
        XCTAssertEqual(blocking.ids, [spice])
        let entry = try XCTUnwrap(blocking.list?.entry(over: spice))
        XCTAssertEqual(entry.name, "The creator of Spice Market")

        let file = file()
        file.write(try XCTUnwrap(blocking.list), for: "mira")
        XCTAssertEqual(file.read(for: "mira"), blocking.list)

        let (after, undone) = try await change(.unblock(entry), in: blocking, over: transport)
        XCTAssertEqual(undone, .done)
        XCTAssertEqual(after.ids, [])
        XCTAssertEqual(functions(transport), ["comic_block_creator", "comic_blocked_creators", "comic_blocked_creators",
                                              "comic_unblock_creator", "comic_blocked_creators"])
        XCTAssertEqual(transport.requests[3].sentJSON, ["p_id": "b1"])
    }

    func testAnUnblockWithoutItsListBringsTheComicsBack() async throws {
        let transport = KeptRequestsTransport([route("comic_unblock_creator", .respond(204)),
                                               route("comic_blocked_creators", .fail(.timedOut))])
        let before = CreatorBlocking(isOffered: true, list: BlockedCreators([spiceEntry]))
        let (blocking, outcome) = try await change(.unblock(spiceEntry), in: before, over: transport)
        XCTAssertEqual(outcome, .done)
        XCTAssertEqual(blocking.ids, [])
        XCTAssertTrue(blocking.isOffered)
    }

    // MARK: Whose it is

    func testNobodyIsAskedForAnotherPersonsList() async {
        let transport = KeptRequestsTransport([route("comic_blocked_creators", .respond(200, json: spiceJSON))])
        let api = Fixture.api(transport, MemoryTokenStore(Fixture.tokens()))
        let read = await thrown { try await api.blockedCreators(of: "somebody-else") }
        XCTAssertNotNil(read as? AccountKeeper.Ending)
        let blocked = await thrown { try await api.change(self.block, in: .init(isOffered: true), for: "somebody-else") }
        XCTAssertNotNil(blocked as? AccountKeeper.Ending)
        XCTAssertTrue(transport.requests.isEmpty)
    }

    private func file() -> BlockedCreatorsFile {
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent("BlockedCreatorsTests-" + UUID().uuidString)
        addTeardownBlock { try? FileManager.default.removeItem(at: folder) }
        return BlockedCreatorsFile(folder: folder)
    }

    func testTheCopyIsForItsPersonOnly() {
        let file = file()
        XCTAssertNil(file.read(for: "mira"))
        let list = BlockedCreators([spiceEntry])
        file.write(list, for: "mira")
        XCTAssertEqual(file.read(for: "mira"), list)
        XCTAssertNil(file.read(for: "ravi"), "Another account's list is never used.")
        XCTAssertNil(file.read(for: "mira"), "It went when somebody else asked.")
        file.write(list, for: "mira")
        file.wipe()
        XCTAssertNil(file.read(for: "mira"))
    }
}
#endif
