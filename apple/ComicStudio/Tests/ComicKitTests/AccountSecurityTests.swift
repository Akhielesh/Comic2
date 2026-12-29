#if DEBUG
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import ComicKit

extension AccountFixture {
    /// The session of another person, who signs in on the same device.
    static let somebodyElse = AccountTokens(
        access: Redacted("access-else"), refresh: Redacted("refresh-else"), expiresAt: now.addingTimeInterval(3600),
        user: AccountUser(id: "99999999-2222-4333-8444-555555555555", email: "else@example.com")
    )
}

final class AccountSecurityTests: XCTestCase {
    private typealias Fixture = AccountFixture

    private let password = Redacted("harbour lights 7")

    private func transport(_ method: String, _ path: String, _ steps: [ScriptedTransport.Step],
                           renewal: ScriptedTransport.Step = .respond(200, json: AccountFixture.sessionJSON()))
        -> KeptRequestsTransport {
        KeptRequestsTransport([
            .init(method: method, host: Fixture.service, path: path, steps: steps),
            .init(method: "POST", host: Fixture.service, path: Fixture.refreshRoute, steps: [renewal])
        ])
    }

    private func api(_ transport: KeptRequestsTransport) -> SignedInAPI {
        Fixture.api(transport, MemoryTokenStore(Fixture.tokens()))
    }

    private func refusal(_ status: Int, _ code: String) -> ScriptedTransport.Step {
        .respond(status, json: #"{"code":\#(status),"error_code":"\#(code)","msg":"The service's own words"}"#)
    }

    /// What a new password that got `steps` for an answer comes to, and how often it was sent.
    private func change(_ steps: ScriptedTransport.Step...) async -> (problem: PasswordProblem?, sent: Int) {
        let transport = transport("PUT", "/auth/v1/user", steps)
        let error = await thrown { try await self.api(transport).changePassword(self.password, for: Fixture.userID) }
        return (error as? PasswordProblem, transport.requests.filter { $0.httpMethod == "PUT" }.count)
    }

    // MARK: The rules

    func testTheWebsRulesInItsOrder() {
        func problem(_ password: String, _ confirmation: String? = nil) -> String? {
            PasswordRules.problem(password: password, confirmation: confirmation ?? password)?.message
        }
        XCTAssertNil(problem("abcdefg1"))
        XCTAssertEqual(problem(""), "Password must be at least 8 characters.")
        XCTAssertEqual(problem("abcdef1", "other"), "Password must be at least 8 characters.")
        XCTAssertEqual(problem("abcdefgh"), "Password must include letters and numbers.")
        XCTAssertEqual(problem("12345678"), "Password must include letters and numbers.")
        XCTAssertEqual(problem("éééééééé1"), "Password must include letters and numbers.", "a to z, as on the web")
        XCTAssertEqual(problem("abcdefg1", "abcdefg2"), "Those passwords don’t match.")
        XCTAssertNil(problem("a1😀😀😀"), "counted as the web counts")
        XCTAssertNil(problem(" abcdef1"), "nothing is trimmed")
        XCTAssertEqual(PasswordRules.problem(password: "abcdefg1", confirmation: "")?.field, .confirmation)
        XCTAssertEqual(PasswordRules.problem(password: "abc", confirmation: "")?.field, .password)
    }

    // MARK: Changing it

    func testANewPasswordIsSentOnce() async throws {
        let transport = transport("PUT", "/auth/v1/user", [.respond(200, json: #"{"id":"\#(Fixture.userID)"}"#)])
        try await api(transport).changePassword(password, for: Fixture.userID)
        XCTAssertEqual(transport.requests.count, 1)
        let request = try XCTUnwrap(transport.requests.first)
        XCTAssertEqual(request.url?.absoluteString, "https://\(Fixture.service)/auth/v1/user")
        XCTAssertEqual(request.sentJSON, ["password": "harbour lights 7"] as NSDictionary)
        XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer " + Fixture.accessToken())
        XCTAssertEqual(request.value(forHTTPHeaderField: "Content-Type"), "application/json")
        XCTAssertNil(request.value(forHTTPHeaderField: "Origin"))
    }

    func testWhatTheServiceRefusesIsAnsweredOnce() async {
        let refusals: [(Int, String, PasswordProblem)] = [
            (422, "weak_password", .tooWeak), (422, "same_password", .sameAsNow), (400, "validation_failed", .notAllowed),
            (400, "reauthentication_needed", .needsFreshSignIn), (401, "reauth_nonce_missing", .needsFreshSignIn),
            (422, "reauthentication_not_valid", .needsFreshSignIn), (401, "insufficient_aal", .needsCode),
            (429, "over_request_rate_limit", .tooManyTries), (500, "unexpected_failure", .unavailable)
        ]
        for (status, code, problem) in refusals {
            let answer = await change(refusal(status, code))
            XCTAssertEqual(answer.problem, problem, code)
            XCTAssertEqual(answer.sent, 1, code)
            XCTAssertFalse(problem.message.contains("service's own words"))
        }
    }

    func testANetworkFailureIsNeverRepeated() async {
        let offline = await change(.fail(.notConnectedToInternet), .respond(200, json: "{}"))
        XCTAssertEqual(offline.problem, .offline)
        XCTAssertEqual(offline.sent, 1)
        for step in [ScriptedTransport.Step.fail(.networkConnectionLost), .fail(.timedOut), .respond(504), .respond(502)] {
            let answer = await change(step, .respond(200, json: "{}"))
            XCTAssertEqual(answer.problem, .unsure, "it may have changed")
            XCTAssertEqual(answer.sent, 1)
        }
    }

    func testATokenThatRanOutIsRenewedAndAskedOnceMore() async {
        let renewed = await change(refusal(403, "bad_jwt"), .respond(200, json: "{}"))
        XCTAssertNil(renewed.problem)
        XCTAssertEqual(renewed.sent, 2, "the first was refused before anything was done")
        let stillRefused = await change(refusal(403, "bad_jwt"), refusal(422, "weak_password"))
        XCTAssertEqual(stillRefused.problem, .tooWeak)
        let twice = await change(refusal(403, "bad_jwt"))
        XCTAssertEqual(twice.problem, .unavailable)
        XCTAssertEqual(twice.sent, 2, "never a third time")
    }

    func testASessionThatIsOverIsSaidAsThat() async {
        let transport = transport("PUT", "/auth/v1/user", [refusal(403, "session_not_found")],
                                  renewal: refusal(400, "refresh_token_not_found"))
        let store = MemoryTokenStore(Fixture.tokens())
        let error = await thrown { try await Fixture.api(transport, store).changePassword(self.password, for: Fixture.userID) }
        XCTAssertEqual(error as? AccountKeeper.Ending, .signedOut)
        XCTAssertNil(store.load())
        let owing = MemoryTokenStore(Fixture.tokens(factors: [.init(id: "f1")]))
        let early = await thrown { try await Fixture.api(transport, owing).changePassword(self.password, for: Fixture.userID) }
        XCTAssertEqual(early as? AccountKeeper.Ending, .signedOut, "nothing is sent before the code is given")
        XCTAssertEqual(transport.requests.filter { $0.httpMethod == "PUT" }.count, 1)
    }

    /// Runs `ask` as Mira, whose session ends in `seconds`, and lets somebody else sign in once the first request has left.
    private func asSomebodyElseSignsIn(_ transport: KeptRequestsTransport, endsIn seconds: TimeInterval = 3600,
                                       _ ask: @escaping @Sendable (SignedInAPI) async throws -> Void) async -> Error? {
        let api = Fixture.api(transport, MemoryTokenStore(Fixture.tokens(endsIn: seconds)))
        let asking = Task { try await ask(api) }
        while transport.requests.isEmpty { await Task.yield() }
        await api.keeper.adopt(Fixture.somebodyElse)
        return await thrown { try await asking.value }
    }

    func testAPasswordIsNeverSentForThePersonWhoSignsInNext() async {
        let secret = password
        let jwt = #"{"code":403,"error_code":"bad_jwt","msg":"token is expired"}"#
        let refused = transport("PUT", "/auth/v1/user", [.respond(403, json: jwt, delayMs: 100), .respond(200, json: "{}")])
        let afterRefusal = await asSomebodyElseSignsIn(refused) { try await $0.changePassword(secret, for: Fixture.userID) }
        XCTAssertEqual(afterRefusal as? AccountKeeper.Ending, .signedOut)
        XCTAssertEqual(refused.requests.map { $0.value(forHTTPHeaderField: "Authorization") },
                       ["Bearer " + Fixture.accessToken()])

        let renewing = transport("PUT", "/auth/v1/user", [.respond(200, json: "{}")],
                                 renewal: .respond(200, json: Fixture.sessionJSON(), delayMs: 100))
        let duringRenewal = await asSomebodyElseSignsIn(renewing, endsIn: 10) {
            try await $0.changePassword(secret, for: Fixture.userID)
        }
        XCTAssertEqual(duringRenewal as? AccountKeeper.Ending, .signedOut)
        XCTAssertEqual(renewing.requests.map { $0.url?.path }, [Fixture.refreshRoute])
    }

    func testNobodyElsesDevicesAreSignedOut() async {
        let jwt = #"{"code":403,"error_code":"bad_jwt","msg":"token is expired"}"#
        let refused = transport("POST", "/auth/v1/logout", [.respond(403, json: jwt, delayMs: 100), .respond(204)])
        let error = await asSomebodyElseSignsIn(refused) { try await $0.signOutOthers(for: Fixture.userID) }
        XCTAssertEqual(error as? AccountKeeper.Ending, .signedOut)
        XCTAssertEqual(refused.requests.count, 1)
    }

    func testADoubtStaysUntilAnAnswerSettlesIt() {
        XCTAssertTrue(PasswordProblem.unsure.leavesDoubt(afterUnsure: false))
        for problem in [PasswordProblem.offline, .unavailable, .tooManyTries, .needsFreshSignIn, .needsCode, .unsure] {
            XCTAssertTrue(problem.leavesDoubt(afterUnsure: true), "it says nothing about the try before")
        }
        for problem in [PasswordProblem.tooWeak, .notAllowed, .sameAsNow] {
            XCTAssertFalse(problem.leavesDoubt(afterUnsure: true))
        }
        XCTAssertFalse(PasswordProblem.offline.leavesDoubt(afterUnsure: false))

        XCTAssertEqual(PasswordProblem.offline.said(afterUnsure: true), .unsure, "never that it did not change")
        XCTAssertEqual(PasswordProblem.unavailable.said(afterUnsure: true), .unsure)
        XCTAssertEqual(PasswordProblem.tooManyTries.said(afterUnsure: true), .tooManyTries)
        XCTAssertEqual(PasswordProblem.offline.said(afterUnsure: false), .offline)
    }

    func testTheSamePasswordAfterAnAnswerThatNeverCameMeansItChanged() {
        XCTAssertTrue(PasswordProblem.sameAsNow.isDone(afterUnsure: true))
        XCTAssertFalse(PasswordProblem.sameAsNow.isDone(afterUnsure: false))
        XCTAssertFalse(PasswordProblem.tooWeak.isDone(afterUnsure: true))
        XCTAssertNil(PasswordProblem.from(CancellationError()))
    }

    func testOnlyARefusedPasswordSendsThePersonBackToTheField() {
        for problem in [PasswordProblem.tooWeak, .sameAsNow, .notAllowed] { XCTAssertTrue(problem.isAboutTheWords) }
        for problem in [PasswordProblem.needsFreshSignIn, .needsCode, .tooManyTries, .offline, .unsure, .unavailable] {
            XCTAssertFalse(problem.isAboutTheWords)
        }
    }

    // MARK: Other devices

    func testSigningOutTheOthersKeepsThisSession() async throws {
        let transport = transport("POST", "/auth/v1/logout", [.respond(204)])
        let store = MemoryTokenStore(Fixture.tokens())
        try await Fixture.api(transport, store).signOutOthers(for: Fixture.userID)
        XCTAssertEqual(transport.requests.count, 1)
        XCTAssertEqual(transport.requests.first?.url?.absoluteString,
                       "https://\(Fixture.service)/auth/v1/logout?scope=others")
        XCTAssertNil(transport.requests.first?.httpBody)
        XCTAssertEqual(store.load(), Fixture.tokens())
        let failing = api(self.transport("POST", "/auth/v1/logout", [.respond(500)]))
        let refused = await thrown { try await failing.signOutOthers(for: Fixture.userID) }
        XCTAssertEqual((refused as? AccountServiceFailure)?.status, 500, "a refusal is never called done")
    }

    func testTheListIsReadWithTheWebsRequestAndRules() async throws {
        let transport = transport("GET", "/rest/v1/user_devices", [.respond(200, json: """
        [{"id":7,"device_id":"b","device_name":"Mac · Chrome","user_agent":"A","last_seen":"2027-01-15T07:55:00.123456+00:00","created_at":"2026-12-01T09:00:00+00:00"},
         {"id":8,"device_id":"c","device_name":"Mac · Chrome","user_agent":"A","last_seen":"2027-01-14T07:55:00+00:00","created_at":"2026-11-01T09:00:00+00:00"},
         {"id":9,"device_id":"d","device_name":"Mac · Chrome","user_agent":"B","last_seen":"2027-01-15T05:00:00+00:00","created_at":null},
         {"id":10,"device_id":"e","device_name":"iPhone · Safari","last_seen":"2026-12-02T08:00:00+00:00"},
         {"id":11,"device_id":"f","device_name":"Windows · Edge","last_seen":"2026-12-01T07:59:00+00:00"},
         {"id":12,"device_id":"g","device_name":"Linux · Firefox","last_seen":"yesterday"}]
        """)])
        let devices = try await api(transport).devices(now: Fixture.now)
        XCTAssertEqual(transport.requests.first?.queryValue("select"), "*")
        XCTAssertEqual(transport.requests.first?.queryValue("order"), "last_seen.desc")
        XCTAssertEqual(devices.map(\.name), ["Mac · Chrome", "Mac · Chrome", "iPhone · Safari"],
                       "one line for each browser, none older than 45 days, the newest first")
        XCTAssertEqual(Set(devices.map(\.id)).count, 3)
        let zone = try XCTUnwrap(TimeZone(identifier: "UTC"))
        XCTAssertEqual(devices.map { $0.lastSeenWords(now: Fixture.now, timeZone: zone) },
                       ["Last seen 5 minutes ago", "Last seen 3 hours ago", "Last seen Dec 2, 2026"])
        XCTAssertEqual(devices.map { $0.firstSeenWords(timeZone: zone) }, ["First seen Dec 1, 2026", nil, nil])
    }

    func testLastSeenInTheWebsSteps() {
        func words(_ seconds: TimeInterval) -> String {
            AccountDevice(id: "a", name: "a", lastSeen: Fixture.now.addingTimeInterval(-seconds), firstSeen: nil)
                .lastSeenWords(now: Fixture.now)
        }
        XCTAssertEqual(words(-300), "Last seen just now", "a clock that runs ahead")
        XCTAssertEqual(words(119), "Last seen just now")
        XCTAssertEqual(words(120), "Last seen 2 minutes ago")
        XCTAssertEqual(words(3600), "Last seen 1 hour ago")
        XCTAssertEqual(words(23 * 3600 + 3599), "Last seen 23 hours ago")
    }
}
#endif
