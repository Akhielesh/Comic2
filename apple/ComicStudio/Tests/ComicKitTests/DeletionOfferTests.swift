#if DEBUG
import Foundation
import XCTest
@testable import ComicKit

/// The last row of Account: Delete my account is always there, and says honestly what it can do now.
final class DeletionOfferTests: XCTestCase {
    private typealias Fixture = AccountFixture

    private func offer(_ steps: ScriptedTransport.Step...) async -> DeletionOffer {
        let transport = KeptRequestsTransport([.init(host: DreamStreamHosts.apiHost, path: "/api/account/deletion",
                                                     steps: steps)])
        return DeletionOffer(try? await Fixture.api(transport, MemoryTokenStore(Fixture.tokens())).deletion())
    }

    func testTheRowFollowsTheServersAnswer() async {
        let ready = await offer(.respond(200, json: #"{"available":true,"state":"none"}"#))
        XCTAssertEqual(ready, .ready)
        let notYet = await offer(.respond(200, json: #"{"available":false,"state":"none"}"#))
        XCTAssertEqual(notYet, .notYet)
        let scheduled = await offer(.respond(200, json:
            #"{"available":true,"state":"scheduled","purgeAfter":"2027-01-09T10:00:00Z"}"#))
        XCTAssertEqual(scheduled, .ready, "The sheet says until when the account can be kept.")
    }

    func testNoAnswerIsNotTakenForANo() async {
        for step in [ScriptedTransport.Step.fail(.notConnectedToInternet), .fail(.timedOut), .respond(503), .respond(500),
                     .respond(200, json: "[]")] {
            let answer = await offer(step)
            XCTAssertEqual(answer, .unknown)
        }
    }

    func testTheWordsAreTheServersOwn() {
        XCTAssertEqual(DeletionOffer.notYetTitle + " " + DeletionOffer.notYetDetail,
                       "Deleting an account isn’t available yet. Contact support and we’ll do it for you.")
    }
}
#endif
