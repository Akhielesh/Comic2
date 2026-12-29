#if DEBUG
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import ComicKit

final class AccountServiceClientTests: XCTestCase {
    private typealias Fixture = AccountFixture

    private func transport(_ path: String, _ steps: ScriptedTransport.Step...) -> KeptRequestsTransport {
        KeptRequestsTransport([.init(method: "POST", host: Fixture.service, path: path, steps: steps)])
    }

    func testPasswordSignInSendsTheCheckAndReadsTheSession() async throws {
        let transport = transport("/auth/v1/token", .respond(200, json: Fixture.sessionJSON()))
        let tokens = try await Fixture.client(transport).signIn(
            email: "  Mira@Example.com ", password: Redacted("pass word"), captchaToken: Redacted("check-1")
        )
        XCTAssertEqual(tokens.refresh.value, "refresh-two")
        XCTAssertEqual(tokens.expiresAt, Fixture.now.addingTimeInterval(3600))
        XCTAssertEqual(tokens.user.username, "mira_draws")
        XCTAssertEqual(tokens.user.shownName, "Mira Vale")
        XCTAssertEqual(tokens.user.initials, "MV")
        XCTAssertEqual(tokens.user.signInMethod, "Using email")
        XCTAssertFalse(tokens.owesCode)

        let sent = try XCTUnwrap(transport.requests.first)
        XCTAssertEqual(sent.queryValue("grant_type"), "password")
        XCTAssertEqual(sent.value(forHTTPHeaderField: "apikey"), ComicCatalogAPI.anonymousKey)
        XCTAssertNil(sent.value(forHTTPHeaderField: "Origin"))
        XCTAssertEqual(sent.sentJSON, [
            "email": "mira@example.com", "password": "pass word",
            "gotrue_meta_security": ["captcha_token": "check-1"]
        ] as NSDictionary)
    }

    func testAnUnconfirmedAddressIsSignedOutAgain() async {
        let transport = KeptRequestsTransport([
            .init(method: "POST", host: Fixture.service, path: "/auth/v1/token",
                  steps: [.respond(200, json: Fixture.sessionJSON(confirmed: false))]),
            .init(method: "POST", host: Fixture.service, path: "/auth/v1/logout", steps: [.respond(204)])
        ])
        let error = await thrown {
            try await Fixture.client(transport).signIn(email: "a@example.com", password: Redacted("p"),
                                                       captchaToken: Redacted("c"))
        }
        XCTAssertEqual(error as? SignInProblem, .emailNotConfirmed)
        XCTAssertEqual(transport.requests.last?.queryValue("scope"), "local")
    }

    func testRefusalsReadInPlainWords() async {
        let cases: [(ScriptedTransport.Step, SignInProblem)] = [
            (.respond(400, json: #"{"code":400,"error_code":"invalid_credentials","msg":"Invalid login credentials"}"#),
             .wrongPassword),
            (.respond(400, json: #"{"error":"invalid_grant","error_description":"Email not confirmed"}"#),
             .emailNotConfirmed),
            (.respond(400, json: #"{"code":400,"error_code":"captcha_failed","msg":"captcha protection"}"#),
             .checkFailed),
            (.respond(429, json: #"{"code":429,"error_code":"over_request_rate_limit","msg":"wait"}"#), .tooManyTries),
            (.respond(500, json: "{}"), .unavailable),
            (.fail(.notConnectedToInternet), .offline),
            (.fail(.networkConnectionLost), .dropped)
        ]
        for (step, expected) in cases {
            let client = Fixture.client(transport("/auth/v1/token", step))
            let error = await thrown {
                try await client.signIn(email: "a@example.com", password: Redacted("p"), captchaToken: Redacted("c"))
            }
            XCTAssertEqual(error.flatMap(SignInProblem.from), expected)
        }
        XCTAssertNil(SignInProblem.from(CancellationError()))
        XCTAssertNil(SignInProblem.from(URLError(.cancelled)))
        for error in [URLError(.cancelled), URLError(.networkConnectionLost), CancellationError()] as [Error] {
            XCTAssertTrue(SignInProblem.isInterruption(error), "The system can end a request like this: \(error)")
        }
        for error in [AccountServiceFailure(status: 400, code: "invalid_credentials"), APIFailure(status: 503),
                      SignInProblem.checkFailed] as [Error] {
            XCTAssertFalse(SignInProblem.isInterruption(error), "An answer is said as it is: \(error)")
        }
    }

    func testNoProblemShowsACodeOrAnExclamationMark() {
        let all: [SignInProblem] = [
            .wrongPassword, .emailNotConfirmed, .wrongCode, .codeExpired, .wrongRecoveryCode, .tooManyRecoveryCodes,
            .checkFailed, .tooManyTries, .accountUnavailable, .tookTooLong, .offline, .dropped, .unavailable,
            .sessionEnded, .emailHasAccount
        ]
        for problem in all {
            XCTAssertFalse(problem.message.contains("!"), problem.message)
            XCTAssertFalse(problem.message.contains("_"), problem.message)
            XCTAssertNil(problem.message.range(of: #"\b[45]\d\d\b"#, options: .regularExpression), problem.message)
        }
    }

    func testTwoStepSignInOwesACodeUntilItIsVerified() async throws {
        let factors = """
        [{"id":"factor-1","status":"verified","factor_type":"totp"},
         {"id":"factor-2","status":"unverified","factor_type":"totp"}]
        """
        let transport = KeptRequestsTransport([
            .init(method: "POST", host: Fixture.service, path: "/auth/v1/token",
                  steps: [.respond(200, json: Fixture.sessionJSON(factors: factors))]),
            .init(method: "POST", host: Fixture.service, path: "/auth/v1/factors/factor-1/challenge",
                  steps: [.respond(200, json: #"{"id":"challenge-1","type":"totp","expires_at":1800000300}"#)]),
            .init(method: "POST", host: Fixture.service, path: "/auth/v1/factors/factor-1/verify", steps: [
                .respond(422, json: #"{"code":422,"error_code":"mfa_verification_failed","msg":"Invalid TOTP code"}"#),
                .respond(200, json: Fixture.sessionJSON(name: "three", aal: "aal2", factors: factors))
            ])
        ])
        let client = Fixture.client(transport)
        let first = try await client.signIn(email: "a@example.com", password: Redacted("p"),
                                            captchaToken: Redacted("c"))
        XCTAssertEqual(first.user.factors.map(\.id), ["factor-1"])
        XCTAssertTrue(first.owesCode)
        let factor = try XCTUnwrap(first.user.factors.first)
        let challenge = try await client.challenge(factor, access: first.access)
        XCTAssertEqual(challenge, "challenge-1")
        let wrong = await thrown {
            try await client.verify(code: "000000", factor: factor, challenge: challenge, access: first.access)
        }
        XCTAssertEqual(wrong.flatMap(SignInProblem.from), .wrongCode)
        let second = try await client.verify(code: "123456", factor: factor, challenge: challenge,
                                             access: first.access)
        XCTAssertFalse(second.owesCode)
        let sent = try XCTUnwrap(transport.requests.last)
        XCTAssertEqual(sent.sentJSON, ["challenge_id": "challenge-1", "code": "123456"] as NSDictionary)
        XCTAssertEqual(sent.value(forHTTPHeaderField: "Authorization"), "Bearer \(first.access.value)")
    }

    /// A session that owes its code, on an account whose authenticator apps are `ids`, and their answers in turn.
    private func stepUp(_ ids: [String], _ answers: [ScriptedTransport.Step])
        async -> (Result<AccountTokens, Error>, [String]) {
        let factors = ids.map { #"{"id":"\#($0)","status":"verified","factor_type":"totp"}"# }.joined(separator: ",")
        var routes: [ScriptedTransport.Route] = [
            .init(host: Fixture.service, path: "/auth/v1/user",
                  steps: [.respond(200, json: #"{"id":"\#(Fixture.userID)","factors":[\#(factors)]}"#)]),
            .init(method: "POST", host: Fixture.service, path: Fixture.refreshRoute,
                  steps: [.respond(200, json: Fixture.sessionJSON(name: "renewed"))])
        ]
        for (id, answer) in zip(ids, answers) {
            routes.append(.init(method: "POST", host: Fixture.service, path: "/auth/v1/factors/\(id)/challenge",
                                steps: [.respond(200, json: #"{"id":"challenge-\#(id)"}"#)]))
            routes.append(.init(method: "POST", host: Fixture.service, path: "/auth/v1/factors/\(id)/verify",
                                steps: [answer]))
        }
        let transport = KeptRequestsTransport(routes)
        // The kept session knows only an authenticator app that has been removed since.
        let session = Fixture.tokens(factors: [.init(id: "gone")])
        let result: Result<AccountTokens, Error>
        do {
            result = .success(try await Fixture.client(transport).stepUp(code: "123456", session: session))
        } catch {
            result = .failure(error)
        }
        return (result, transport.requests.compactMap { $0.url?.lastPathComponent })
    }

    func testACodeIsTriedOnEveryAuthenticatorApp() async throws {
        let wrong = ScriptedTransport.Step.respond(422, json: #"{"code":422,"error_code":"mfa_verification_failed"}"#)
        let expired = ScriptedTransport.Step.respond(422, json: #"{"code":422,"error_code":"mfa_challenge_expired"}"#)
        let right = ScriptedTransport.Step.respond(200, json: Fixture.sessionJSON(name: "three", aal: "aal2"))
        let (second, asked) = await stepUp(["old-phone", "new-phone"], [wrong, right])
        XCTAssertEqual(try second.get().refresh.value, "refresh-three")
        XCTAssertEqual(asked, ["user", "challenge", "verify", "challenge", "verify"])
        let (afterExpiry, _) = await stepUp(["old-phone", "new-phone"], [expired, right])
        XCTAssertEqual(try afterExpiry.get().refresh.value, "refresh-three")
        let (none, _) = await stepUp(["old-phone", "new-phone"], [wrong, wrong])
        XCTAssertThrowsError(try none.get()) { XCTAssertEqual(SignInProblem.from($0), .wrongCode) }
    }

    func testOnlyACodeThatDoesNotFitMovesOnToTheNextApp() async {
        for refusal in [#"{"code":422,"error_code":"mfa_verification_rejected"}"#,
                        #"{"code":429,"error_code":"over_request_rate_limit"}"#] {
            let status = refusal.contains("429") ? 429 : 422
            let (result, asked) = await stepUp(["one", "two"], [.respond(status, json: refusal), .respond(500)])
            XCTAssertThrowsError(try result.get())
            XCTAssertEqual(asked, ["user", "challenge", "verify"], refusal)
        }
    }

    func testTwoStepSignInTurnedOffMeanwhileNeedsNoCode() async throws {
        let (result, asked) = await stepUp([], [])
        let session = try result.get()
        XCTAssertEqual(session.refresh.value, "refresh-renewed")
        XCTAssertFalse(session.owesCode)
        XCTAssertEqual(asked, ["user", "token"])
    }

    func testARecoveryCodeIsCalledWrongOnlyWhenItIs() async {
        let cases: [(String, SignInProblem)] = [
            ("invalid_code", .wrongRecoveryCode), ("too_many", .tooManyRecoveryCodes), ("session_revoked", .sessionEnded),
            ("signed_out", .sessionEnded), ("failed", .unavailable), ("something_new", .unavailable)
        ]
        for (word, problem) in cases {
            let client = Fixture.client(transport("/rest/v1/rpc/live_mfa_recover",
                                                  .respond(200, json: #"{"ok":false,"error":"\#(word)"}"#)))
            let error = await thrown { try await client.redeemRecoveryCode("AAAA-BBBB-CCCC", access: Redacted("a")) }
            XCTAssertEqual(error as? SignInProblem, problem, word)
        }
    }

    func testRecoveryCodes() async throws {
        let transport = transport("/rest/v1/rpc/live_mfa_recover",
                                  .respond(200, json: #"{"ok":false,"error":"invalid_code"}"#),
                                  .respond(200, json: #"{"ok":false,"error":"too_many"}"#),
                                  .respond(200, json: #"{"ok":true,"removed":1}"#))
        let client = Fixture.client(transport)
        let first = await thrown { try await client.redeemRecoveryCode("AAAA-BBBB-CCCC", access: Redacted("a")) }
        let second = await thrown { try await client.redeemRecoveryCode("AAAA-BBBB-CCCC", access: Redacted("a")) }
        XCTAssertEqual(first as? SignInProblem, .wrongRecoveryCode)
        XCTAssertEqual(second as? SignInProblem, .tooManyRecoveryCodes)
        try await client.redeemRecoveryCode("AAAA-BBBB-CCCC", access: Redacted("a"))
        XCTAssertEqual(transport.requests.last?.sentJSON, ["p_code": "AAAA-BBBB-CCCC"] as NSDictionary)
    }

    func testVerifyingATokenHashAndReadingTheUser() async throws {
        let transport = KeptRequestsTransport([
            .init(method: "POST", host: Fixture.service, path: "/auth/v1/verify",
                  steps: [.respond(200, json: Fixture.sessionJSON())]),
            .init(method: "GET", host: Fixture.service, path: "/auth/v1/user", steps: [
                .respond(200, json: #"{"id":"u","email":"x@example.com","user_metadata":{"display_name":" Ada "}}"#)
            ])
        ])
        let client = Fixture.client(transport)
        _ = try await client.verify(tokenHash: Redacted("hash-1"))
        XCTAssertEqual(transport.requests.first?.sentJSON, ["token_hash": "hash-1", "type": "magiclink"] as NSDictionary)
        let user = try await client.user(access: Redacted("a"))
        XCTAssertEqual(user.shownName, "Ada")
        XCTAssertEqual(user.initials, "A")
        XCTAssertFalse(user.isEmailConfirmed)
    }

    func testClaimsAreReadOnlyFromAWellFormedToken() {
        let claims = AccessTokenClaims(Redacted(Fixture.accessToken(aal: "aal2")))
        XCTAssertEqual(claims?.assuranceLevel, "aal2")
        XCTAssertEqual(claims?.expiresAt, Date(timeIntervalSince1970: 1_800_003_600))
        XCTAssertNil(AccessTokenClaims(Redacted("not.a-token")))
        XCTAssertNil(AccessTokenClaims(Redacted("a.b.c")))
        XCTAssertTrue(Fixture.tokens(factors: [.init(id: "f")]).owesCode)
        XCTAssertFalse(Fixture.tokens(aal: "aal2", factors: [.init(id: "f")]).owesCode)
    }

    func testAKeptSessionReadsBackAndNeverPrints() throws {
        let tokens = Fixture.tokens(factors: [.init(id: "f")])
        let data = try JSONEncoder().encode(tokens)
        XCTAssertEqual(try JSONDecoder().decode(AccountTokens.self, from: data), tokens)
        XCTAssertFalse("\(tokens)".contains("refresh-one"))
        XCTAssertFalse(String(reflecting: tokens).contains(tokens.access.value))
    }

    func testFormRules() {
        XCTAssertTrue(SignInForm.looksLikeEmail(" Mira@Example.com "))
        for bad in ["", "mira", "mira@", "@example.com", "mira@example", "a b@example.com", "a@b@example.com", "a@b..c"] {
            XCTAssertFalse(SignInForm.looksLikeEmail(bad), bad)
        }
        XCTAssertEqual(SignInForm.codeDigits("12 34-5678"), "123456")
        XCTAssertEqual(SignInForm.codeDigits("١٢٣"), "123")
        XCTAssertTrue(SignInForm.looksLikeRecoveryCode("abcd-efgh-1234"))
        XCTAssertFalse(SignInForm.looksLikeRecoveryCode("abcd-efgh"))
    }
}
#endif
