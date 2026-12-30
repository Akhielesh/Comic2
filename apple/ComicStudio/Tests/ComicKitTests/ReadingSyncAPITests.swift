#if DEBUG
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import ComicKit

/// What is sent to the account about the reading places, and to whom it is asked for.
final class ReadingSyncAPITests: XCTestCase {
    private typealias Fixture = AccountFixture
    private let slug = LibrarySamples.slug(1)

    private func transport(_ steps: ScriptedTransport.Step...) -> KeptRequestsTransport {
        KeptRequestsTransport([.init(method: "POST", host: Fixture.service, path: "/rest/v1/rpc/comic_reader_library",
                                     steps: steps)])
    }

    private func api(_ transport: KeptRequestsTransport) -> SignedInAPI {
        Fixture.api(transport, MemoryTokenStore(Fixture.tokens()))
    }

    private var save: PlaceSave {
        PlaceSave(comic: slug, page: 4, lastPage: 12, readAt: Fixture.now, epoch: "e1", revision: 0)
    }

    func testEachQuestionNamesThePersonAndTheConsent() async throws {
        for (action, name) in [(ReadingSyncAction.get, "get"), (.enable, "enable"), (.clear, "clear"), (.disable, "disable")] {
            let transport = transport(.respond(200, json: #"{"enabled":true,"epoch":"e2","reads":[]}"#))
            let answer = try await api(transport).readingSync(action, epoch: "e1", for: Fixture.userID)
            XCTAssertEqual(answer, SyncedReading(isOn: true, epoch: "e2", places: []))
            let sent = try XCTUnwrap(transport.requests.first)
            XCTAssertEqual(sent.sentJSON, ["p_owner": Fixture.userID, "p_action": name, "p_epoch": "e1"])
            XCTAssertEqual(sent.value(forHTTPHeaderField: "Authorization"), "Bearer \(Fixture.accessToken())")
            XCTAssertEqual(sent.value(forHTTPHeaderField: "Content-Type"), "application/json")
        }
        let first = transport(.respond(200, json: #"{"enabled":false,"epoch":null,"reads":[]}"#))
        _ = try await api(first).readingSync(.get, epoch: nil, for: Fixture.userID)
        XCTAssertEqual(first.requests.first?.sentJSON, ["p_owner": Fixture.userID, "p_action": "get"])
    }

    func testADroppedQuestionIsAskedOnceMore() async throws {
        let dropped = transport(.fail(.networkConnectionLost),
                                .respond(200, json: #"{"enabled":true,"epoch":"e1","reads":[]}"#))
        let answer = try await api(dropped).readingSync(.enable, epoch: nil, for: Fixture.userID)
        XCTAssertTrue(answer.isOn)
        XCTAssertEqual(dropped.requests.count, 2)

        let gone = transport(.respond(503, json: "{}"))
        let error = await thrown { try await self.api(gone).readingSync(.disable, epoch: "e1", for: Fixture.userID) }
        XCTAssertNotNil(error, "somebody waits at the switch")
        XCTAssertEqual(gone.requests.count, 2)
    }

    func testAPageIsSentWithItsRevision() async throws {
        let transport = transport(.respond(200, json: #"{"saved":true,"revision":1}"#))
        let answer = try await api(transport).savePlace(save, for: Fixture.userID)
        XCTAssertEqual(answer, .saved(revision: 1))
        XCTAssertEqual(transport.requests.first?.sentJSON, [
            "p_owner": Fixture.userID, "p_action": "save", "p_epoch": "e1", "p_slug": slug, "p_page": 4,
            "p_last_page": 12, "p_revision": 0
        ])
    }

    func testARefusedPageIsNoError() async throws {
        for json in [#"{"saved":false}"#, #"{"saved":true}"#] {
            let answer = try await api(transport(.respond(200, json: json))).savePlace(save, for: Fixture.userID)
            XCTAssertEqual(answer, .refused, json)
        }
    }

    func testAPageThatDidNotArriveIsNotSentAgainByItself() async {
        let transport = transport(.fail(.networkConnectionLost))
        let error = await thrown { try await self.api(transport).savePlace(self.save, for: Fixture.userID) }
        XCTAssertNotNil(error)
        XCTAssertEqual(transport.requests.count, 1)
    }

    func testNobodyIsAskedForAnotherPersonsPlaces() async {
        let transport = transport(.respond(200, json: #"{"enabled":true,"epoch":"e1","reads":[]}"#))
        let error = await thrown { try await self.api(transport).readingSync(.get, epoch: nil, for: "somebody-else") }
        XCTAssertNotNil(error as? AccountKeeper.Ending)
        XCTAssertTrue(transport.requests.isEmpty)
    }
}
#endif
