#if DEBUG
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import ComicKit

/// Asking for an account to be deleted: what is sent, that it is sent once, and what a lost answer comes to.
final class DeletionRequestTests: XCTestCase {
    private typealias Fixture = AccountFixture
    private let path = "/api/account/deletion"
    private let scheduled = #"{"available":true,"state":"scheduled","requestedAt":"2026-12-10T12:00:00.000Z","#
        + #""purgeAfter":"2027-01-09T12:00:00.000Z"}"#
    private let none = #"{"available":true,"state":"none"}"#
    private let gone = #"{"error_code":"refresh_token_not_found","msg":"Gone"}"#

    private func ask(_ steps: ScriptedTransport.Step...) -> ScriptedTransport.Route {
        .init(method: "POST", host: DreamStreamHosts.apiHost, path: path, steps: steps)
    }

    private func status(_ steps: ScriptedTransport.Step...) -> ScriptedTransport.Route {
        .init(host: DreamStreamHosts.apiHost, path: path, steps: steps)
    }

    private func refresh(_ steps: ScriptedTransport.Step...) -> ScriptedTransport.Route {
        .init(method: "POST", host: Fixture.service, path: Fixture.refreshRoute, steps: steps)
    }

    private func api(_ transport: KeptRequestsTransport, _ tokens: AccountTokens? = AccountFixture.tokens()) -> SignedInAPI {
        Fixture.api(transport, MemoryTokenStore(tokens))
    }

    private func delete(over transport: KeptRequestsTransport, looksFirst: Bool = false) async -> DeletionOutcome {
        await api(transport).deleteAccount(Fixture.userID, typed: "DELETE", looksFirst: looksFirst)
    }

    private func isScheduled(_ outcome: DeletionOutcome) -> Bool {
        if case .scheduled(let status) = outcome { return AccountDeletion.day(status.purgeAfter!) == "January 9, 2027" }
        return false
    }

    // MARK: What is sent

    func testTheTypedWordGoesAsItIsAndTheAnswerHasTheDay() async throws {
        let transport = KeptRequestsTransport([ask(.respond(200, json: scheduled))])
        let outcome = await api(transport).deleteAccount(Fixture.userID, typed: "ｄｅｌｅｔｅ ")
        guard case .scheduled(let status) = outcome else { return XCTFail("It is set to be deleted: \(outcome)") }
        XCTAssertEqual(status.signedOutNotice,
                       "Your account is set to be deleted. Sign back in before January 9, 2027 to keep it.")
        XCTAssertEqual(transport.requests.count, 1)
        let sent = try XCTUnwrap(transport.requests.first)
        XCTAssertEqual(sent.httpMethod, "POST")
        XCTAssertEqual(sent.url?.absoluteString, "https://\(DreamStreamHosts.apiHost)\(path)")
        XCTAssertEqual(sent.sentJSON, ["confirm": "ｄｅｌｅｔｅ "])
        XCTAssertEqual(sent.value(forHTTPHeaderField: "Authorization"), "Bearer \(Fixture.accessToken())")
        XCTAssertEqual(sent.value(forHTTPHeaderField: "Content-Type"), "application/json")
        XCTAssertNil(sent.value(forHTTPHeaderField: "Origin"))
    }

    func testTheExtraLinesAreAskedFor() async throws {
        let json = #"{"available":true,"state":"none","details":{"paidPlan":true,"nurseries":2,"classicPublic":1}}"#
        let transport = KeptRequestsTransport([status(.respond(503), .respond(200, json: json), .respond(200, json: none))])
        let api = api(transport)
        let details = try await api.deletionDetails()
        XCTAssertEqual(details, DeletionDetails(hasPlan: true, nurseries: 2, classicComics: 1))
        XCTAssertEqual(transport.requests.map { $0.queryValue("details") }, ["1", "1"], "a read is quietly tried again")
        XCTAssertEqual(transport.requests.map(\.httpMethod), ["GET", "GET"])
        let nothing = try await api.deletionDetails()
        XCTAssertEqual(nothing, DeletionDetails())
    }

    // MARK: Refused

    func testARefusalIsSaidAndNothingIsAskedAgain() async {
        func problem(_ step: ScriptedTransport.Step) async -> DeletionOutcome {
            let transport = KeptRequestsTransport([ask(step)])
            let outcome = await delete(over: transport)
            XCTAssertEqual(transport.requests.count, 1, "a refusal needs no look at the status")
            return outcome
        }
        let word = await problem(.respond(400, json: #"{"error":{"message":"x","code":"CONFIRM_REQUIRED"}}"#))
        XCTAssertEqual(word, .problem(.notConfirmed))
        let hidden = await problem(.respond(503, json: #"{"error":{"message":"x","code":"NOT_AVAILABLE"}}"#))
        XCTAssertEqual(hidden, .problem(.notAvailable))
        let many = await problem(.respond(429, json: #"{"error":{"message":"x","code":"RATE_LIMITED"}}"#))
        XCTAssertEqual(many, .problem(.tooManyTries))
        let missing = await problem(.respond(404, json: "{}"))
        XCTAssertEqual(missing, .problem(.unreachable))
        for code in [URLError.Code.cannotFindHost, .cannotConnectToHost] {
            let unreachable = await problem(.fail(code))
            XCTAssertEqual(unreachable, .problem(.unreachable), "no connection was made, so nothing was asked")
        }
    }

    func testARequestTheSessionWasTooOldForGoesOnceMoreWithTheNewOne() async {
        let transport = KeptRequestsTransport([
            ask(.respond(401, json: "{}"), .respond(200, json: scheduled)),
            refresh(.respond(200, json: Fixture.sessionJSON()))
        ])
        let outcome = await delete(over: transport)
        XCTAssertTrue(isScheduled(outcome))
        XCTAssertEqual(transport.requests.filter { $0.url?.path == path }
                        .map { $0.value(forHTTPHeaderField: "Authorization") },
                       ["Bearer \(Fixture.accessToken())", "Bearer \(Fixture.accessToken(name: "two"))"])
    }

    // MARK: A lost answer

    func testALostAnswerIsLookedUpAndNeverAskedAgain() async {
        let lost: [ScriptedTransport.Step] = [
            .fail(.networkConnectionLost), .fail(.timedOut), .fail(.notConnectedToInternet), .respond(500), .respond(502),
            .respond(503, json: #"{"error":{"message":"x","code":"UNAVAILABLE"}}"#), .respond(504), .respond(408),
            .respond(200, json: "<html>"), .respond(200, json: #"{"available":true,"state":"scheduled"}"#)
        ]
        for step in lost {
            let done = KeptRequestsTransport([ask(step), status(.fail(.timedOut), .respond(200, json: scheduled))])
            let outcome = await delete(over: done)
            XCTAssertTrue(isScheduled(outcome), "\(step)")
            XCTAssertEqual(done.requests.map(\.httpMethod), ["POST", "GET", "GET"], "\(step)")

            let notDone = KeptRequestsTransport([ask(step), status(.respond(200, json: none))])
            let other = await delete(over: notDone)
            XCTAssertEqual(other, .problem(.unreachable), "\(step)")
            XCTAssertEqual(notDone.requests.map(\.httpMethod), ["POST", "GET"], "\(step)")
        }
    }

    func testNobodyIsToldTheAccountStaysWhenNobodyKnows() async {
        let transport = KeptRequestsTransport([ask(.fail(.networkConnectionLost)), status(.fail(.notConnectedToInternet))])
        let outcome = await delete(over: transport)
        XCTAssertEqual(outcome, .problem(.unknown))
        XCTAssertFalse(DeletionProblem.unknown.message.contains("wasn’t deleted"))
        XCTAssertEqual(transport.requests.filter { $0.httpMethod == "POST" }.count, 1)
    }

    func testTheLookForALostAnswerEnds() async {
        let transport = KeptRequestsTransport([status(.respond(200, json: scheduled, delayMs: 60_000))])
        let outcome = await api(transport).deletionOutcome(of: Fixture.userID, within: 0.05)
        XCTAssertEqual(outcome, .problem(.unknown))
    }

    func testTheNextTryLooksBeforeItAsksAgain() async {
        let done = KeptRequestsTransport([status(.respond(200, json: scheduled))])
        let found = await delete(over: done, looksFirst: true)
        XCTAssertTrue(isScheduled(found))
        XCTAssertEqual(done.requests.map(\.httpMethod), ["GET"])

        let notDone = KeptRequestsTransport([status(.respond(200, json: none)), ask(.respond(200, json: scheduled))])
        let asked = await delete(over: notDone, looksFirst: true)
        XCTAssertTrue(isScheduled(asked))
        XCTAssertEqual(notDone.requests.map(\.httpMethod), ["GET", "POST"])

        let silent = KeptRequestsTransport([status(.respond(503))])
        let unknown = await delete(over: silent, looksFirst: true)
        XCTAssertEqual(unknown, .problem(.unknown))
        XCTAssertFalse(silent.requests.contains { $0.httpMethod == "POST" }, "nothing is asked for blindly")
    }

    // MARK: The session

    func testAnEndedSessionAfterALostAnswerIsNotTakenForACertainty() async {
        let transport = KeptRequestsTransport([
            ask(.fail(.networkConnectionLost)), status(.respond(401, json: "{}")), refresh(.respond(400, json: gone))
        ])
        let outcome = await delete(over: transport)
        XCTAssertEqual(outcome, .uncertainlySignedOut)
    }

    func testASessionThatWasOverBeforeAsksForNothing() async {
        let refused = KeptRequestsTransport([ask(.respond(401, json: "{}")), refresh(.respond(400, json: gone))])
        let first = await delete(over: refused)
        XCTAssertEqual(first, .signedOut, "a refused request was never done")

        let nobody = KeptRequestsTransport([])
        let second = await api(nobody, nil).deleteAccount(Fixture.userID, typed: "DELETE")
        XCTAssertEqual(second, .signedOut)
        let owing = await api(nobody, Fixture.tokens(factors: [.init(id: "f")]))
            .deleteAccount(Fixture.userID, typed: "DELETE")
        XCTAssertEqual(owing, .signedOut)
        XCTAssertTrue(nobody.requests.isEmpty)
    }

    func testASessionThatCannotBeRenewedAsksForNothing() async {
        let transport = KeptRequestsTransport([refresh(.fail(.networkConnectionLost)), ask(.respond(200, json: scheduled))])
        let outcome = await api(transport, Fixture.tokens(endsIn: -10)).deleteAccount(Fixture.userID, typed: "DELETE")
        XCTAssertEqual(outcome, .problem(.unreachable))
        XCTAssertFalse(transport.requests.contains { $0.url?.path == path })
    }

    func testSomebodyElsesAccountIsNeverAskedAbout() async {
        let transport = KeptRequestsTransport([ask(.respond(200, json: scheduled)), status(.respond(200, json: scheduled))])
        let other = "99999999-2222-4333-8444-555555555555"
        let asked = await api(transport).deleteAccount(other, typed: "DELETE")
        XCTAssertEqual(asked, .signedOut)
        let looked = await api(transport).deletionOutcome(of: other)
        XCTAssertEqual(looked, .signedOut)
        XCTAssertTrue(transport.requests.isEmpty)
    }

    func testSomebodyElseSigningInMeanwhileIsNeverAskedAbout() async {
        // The first try is refused, and by then the kept session is another person's.
        let transport = KeptRequestsTransport([ask(.respond(401, json: "{}", delayMs: 50), .respond(200, json: scheduled))])
        let api = api(transport)
        async let outcome = api.deleteAccount(Fixture.userID, typed: "DELETE")
        while transport.requests.isEmpty { await Task.yield() }
        let other = AccountTokens(access: Redacted("other"), refresh: Redacted("other"),
                                  expiresAt: Fixture.now.addingTimeInterval(3600),
                                  user: AccountUser(id: "99999999-2222-4333-8444-555555555555", email: nil))
        await api.keeper.adopt(other)
        let result = await outcome
        XCTAssertEqual(result, .signedOut)
        XCTAssertEqual(transport.requests.count, 1)
    }
}
#endif
