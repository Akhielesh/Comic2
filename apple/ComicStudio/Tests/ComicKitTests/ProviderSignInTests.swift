#if DEBUG
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import ComicKit

final class ProviderSignInTests: XCTestCase {
    private let signed = AppCapabilities(isSigned: true, hasPrototype: false)
    private let grant = String(repeating: "g", count: 43)

    private func route(_ path: String, _ steps: ScriptedTransport.Step...,
                       method: String = "POST") -> ScriptedTransport.Route {
        .init(method: method, host: DreamStreamHosts.apiHost, path: path, steps: steps)
    }

    func testGoogleIsOfferedOnlyBesideApple() async {
        func options(apple: String, google: String, _ capabilities: AppCapabilities) async -> SignInOptions {
            await ProviderSignInAPI(transport: KeptRequestsTransport([
                route("/api/auth/apple/status", .respond(200, json: apple), method: "GET"),
                route("/api/auth/google/status", .respond(200, json: google), method: "GET")
            ])).options(capabilities: capabilities)
        }
        let yes = #"{"enabled":true,"native":true}"#, no = #"{"enabled":true,"native":false}"#
        let both = await options(apple: yes, google: yes, signed)
        XCTAssertTrue(both.apple && both.google)
        let googleAlone = await options(apple: no, google: yes, signed)
        XCTAssertFalse(googleAlone.hasProvider)
        let unsigned = await options(apple: yes, google: yes, AppCapabilities(isSigned: false, hasPrototype: false))
        XCTAssertFalse(unsigned.hasProvider)
        let silent = await ProviderSignInAPI(transport: KeptRequestsTransport([])).options(capabilities: signed)
        XCTAssertFalse(silent.hasProvider)
    }

    func testAPersonalCopyOffersGoogleWithoutApple() async {
        let personal = AppCapabilities(isSigned: false, hasPrototype: false, isPersonal: true)
        let yes = #"{"enabled":true,"native":true}"#
        let transport = KeptRequestsTransport([
            route("/api/auth/google/status", .respond(200, json: yes), method: "GET")
        ])
        let options = await ProviderSignInAPI(transport: transport).options(capabilities: personal)
        XCTAssertTrue(options.google)
        XCTAssertFalse(options.apple, "a free Apple Account cannot sign it for that")
        XCTAssertEqual(transport.requests.count, 1, "Apple is not asked about")

        let off = KeptRequestsTransport([
            route("/api/auth/google/status", .respond(200, json: #"{"enabled":false,"native":false}"#), method: "GET")
        ])
        let none = await ProviderSignInAPI(transport: off).options(capabilities: personal)
        XCTAssertFalse(none.hasProvider)

        XCTAssertTrue(SignInOptions.mayHaveProvider(personal))
        XCTAssertTrue(SignInOptions.mayHaveProvider(signed))
        XCTAssertFalse(SignInOptions.mayHaveProvider(AppCapabilities(isSigned: false, hasPrototype: true)))
    }

    func testAWakingServerIsAskedAgainQuietly() async {
        let yes = #"{"enabled":true,"native":true}"#
        let waking = KeptRequestsTransport([
            route("/api/auth/apple/status", .fail(.timedOut), .respond(503), .respond(200, json: yes), method: "GET"),
            route("/api/auth/google/status", .respond(502), .respond(200, json: yes), method: "GET")
        ])
        let options = await ProviderSignInAPI(transport: waking, sleep: { _ in }).options(capabilities: signed)
        XCTAssertTrue(options.apple && options.google)

        let busy = KeptRequestsTransport([
            route("/api/auth/apple/status", .respond(429), .respond(200, json: yes), method: "GET"),
            route("/api/auth/google/status", .respond(429), .respond(200, json: yes), method: "GET")
        ])
        let none = await ProviderSignInAPI(transport: busy, sleep: { _ in }).options(capabilities: signed)
        XCTAssertFalse(none.hasProvider)
        XCTAssertEqual(busy.requests.count, 2, "too many requests is not asked again")
    }

    func testGoogleFromStartToANewPersonsProfile() async throws {
        let transport = KeptRequestsTransport([
            route("/api/auth/google/native/start",
                  .respond(200, json: #"{"authorizationUrl":"https://accounts.google.com/o/oauth2/v2/auth?state=s"}"#)),
            route("/api/auth/google/native/complete",
                  .respond(200, json: #"{"needsProfile":true,"firstName":"Ines","email":"ines@example.com"}"#),
                  .respond(422, json: #"{"code":"username-taken","message":"x","grant":"fresh"}"#),
                  .respond(200, json: #"{"tokenHash":"hash-1"}"#))
        ])
        let api = ProviderSignInAPI(transport: transport)
        let url = try await api.startGoogle(challenge: "challenge", captchaToken: Redacted("check"))
        XCTAssertEqual(url.host, "accounts.google.com")
        XCTAssertNil(transport.requests[0].value(forHTTPHeaderField: "Origin"))
        XCTAssertNil(transport.requests[0].value(forHTTPHeaderField: "Authorization"))

        guard case .needsProfile(var person) = try await api.finishGoogle(grant: Redacted(grant),
                                                                          secret: Redacted("secret")) else {
            return XCTFail("Somebody new fills in a profile.")
        }
        XCTAssertEqual(person.firstName, "Ines")
        XCTAssertEqual(person.grant.value, grant, "Google's grant stays good for the profile")

        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = try XCTUnwrap(TimeZone(identifier: "Pacific/Auckland"))
        let birthday = calendar.date(from: DateComponents(year: 2009, month: 5, day: 9))
        let profile = SignupProfile(firstName: " Ines ", lastName: "Unused", username: "ines_ink", birthday: birthday,
                                    acceptsTerms: true)
        let refusal = await thrown { try await api.finish(person, profile: profile, calendar: calendar) }
        let refused = try XCTUnwrap(refusal as? ProviderSignInAPI.ProfileRefusal)
        XCTAssertTrue(refused.isUsername)
        XCTAssertEqual(refused.message, "That username is taken.")
        person.grant = refused.grant
        let done = try await api.finish(person, profile: profile, calendar: calendar)
        XCTAssertEqual(done, .signedIn(Redacted("hash-1")))
        XCTAssertEqual(transport.requests.last?.sentJSON, [
            "grant": "fresh", "appSecret": "secret",
            "profile": ["username": "ines_ink", "firstName": "Ines", "dob": "2009-05-09", "acceptedTerms": true]
        ] as NSDictionary)
    }

    func testAppleBringsItsOwnGrant() async throws {
        let json = #"{"needsProfile":true,"firstName":"","lastName":"","email":"r@privaterelay.appleid.com","#
            + #""privateEmail":true,"grant":"apple-grant"}"#
        let api = ProviderSignInAPI(transport: KeptRequestsTransport([
            route("/api/auth/apple/native", .respond(200, json: json))
        ]))
        let answer = try await api.finishApple(identityToken: Redacted("i"), authorizationCode: Redacted("a"),
                                               nonce: Redacted("n"), givenName: nil, familyName: nil)
        guard case .needsProfile(let person) = answer else { return XCTFail("Somebody new fills in a profile.") }
        XCTAssertTrue(person.hidesEmail)
        XCTAssertEqual(person.grant.value, "apple-grant")
    }

    func testRefusalsReadAsTheContractSays() async {
        let cases: [(ScriptedTransport.Step, SignInProblem)] = [
            (.respond(409, json: #"{"code":"email-conflict","message":"x"}"#), .emailHasAccount),
            (.respond(409, json: #"{"code":"identity-mismatch","message":"Use the other one."}"#),
             .told("Use the other one.")),
            (.respond(410, json: #"{"message":"x"}"#), .tookTooLong),
            (.respond(400, json: #"{"message":"Please use email signup."}"#), .told("Please use email signup.")),
            (.respond(429, headers: ["Retry-After": "30"]), .tooManyTries),
            (.respond(503, json: #"{"message":"x"}"#), .unavailable)
        ]
        for (step, expected) in cases {
            let api = ProviderSignInAPI(transport: KeptRequestsTransport([
                route("/api/auth/google/native/complete", step)
            ]))
            let error = await thrown { try await api.finishGoogle(grant: Redacted("g"), secret: Redacted("s")) }
            XCTAssertEqual(error as? SignInProblem, expected)
        }
    }

    func testTheCallbackTakesOnlyOurAddressAndGrant() throws {
        let scheme = DreamStreamHosts.appCallbackScheme
        func read(_ text: String) throws -> GoogleCallback { GoogleCallback(try XCTUnwrap(URL(string: text))) }
        XCTAssertEqual(try read("\(scheme):/auth/google#google_finish=\(grant)"), .grant(Redacted(grant)))
        for text in ["\(scheme):/auth/google#google_error=1", "\(scheme):/auth/google#google_finish=short",
                     "\(scheme):/auth/google?google_finish=\(grant)", "\(scheme):/other#google_finish=\(grant)",
                     "\(scheme)://host/auth/google#google_finish=\(grant)", "https:/auth/google#google_finish=\(grant)"] {
            XCTAssertEqual(try read(text), .failed, text)
        }
    }

    func testProfileRules() {
        var profile = SignupProfile(firstName: "Ines", username: "ines_ink", birthday: Date(), acceptsTerms: true)
        XCTAssertTrue(profile.isComplete)
        for name in ["ab", "has space", "dash-ed", "émile", String(repeating: "a", count: 21)] {
            profile.username = name
            XCTAssertFalse(profile.isComplete, name)
        }
        profile.username = "ines_ink"
        profile.birthday = nil
        XCTAssertFalse(profile.isComplete)
    }
}

final class PersonCheckRulesTests: XCTestCase {
    private let site = WebFrameOrigin(scheme: "https", host: DreamStreamHosts.comicsHost, port: 0)

    private func read(_ extra: [String: Any], isMainFrame: Bool = true,
                      origin: WebFrameOrigin? = nil) -> PersonCheckRules.Message? {
        let base: [String: Any] = ["v": 1, "t": "turnstile", "action": "native_signin"]
        return PersonCheckRules.message(base.merging(extra) { $1 }, isMainFrame: isMainFrame, origin: origin ?? site)
    }

    func testMessages() {
        XCTAssertEqual(read(["token": "t"]), .token(Redacted("t")))
        XCTAssertEqual(read(["error": "expired"]), .expired)
        XCTAssertEqual(read(["error": "failed"]), .failed)
        XCTAssertEqual(read(["state": "interactive"]), .needsPerson)
        XCTAssertNil(read([:]))
        XCTAssertNil(read(["token": ""]))
        XCTAssertNil(read(["token": "t", "v": 2]))
        XCTAssertNil(read(["token": "t", "action": "other"]))
        XCTAssertNil(read(["token": "t"], isMainFrame: false))
        XCTAssertNil(read(["token": "t"], origin: .init(scheme: "https", host: "example.com", port: 0)))
        XCTAssertNil(read(["token": "t"], origin: .init(scheme: "http", host: DreamStreamHosts.comicsHost, port: 0)))
        XCTAssertNil(PersonCheckRules.message("token", isMainFrame: true, origin: site))
    }

    func testAPageThatDidNotLoadGetsThreeQuietTries() {
        XCTAssertEqual((0..<5).map(PersonCheckRules.wait(afterMiss:)), [1, 2, 4, nil, nil])
        XCTAssertGreaterThan(PersonCheckRules.longestWait, 7, "The tries fit in the longest wait.")
        XCTAssertLessThan(PersonCheckRules.tokenLasts, 300, "A token is let go before the check would refuse it.")
    }

    func testWhereThePageMayGo() throws {
        for text in [PersonCheckRules.page.absoluteString, "https://challenges.cloudflare.com/turnstile/v0/x",
                     "about:blank", "about:srcdoc"] {
            XCTAssertTrue(PersonCheckRules.allows(try XCTUnwrap(URL(string: text))), text)
        }
        for text in ["http://comics.dreamstreamstudio.ai/", "https://dreamstreamstudio.ai/", "https://cloudflare.com/",
                     "https://challenges.cloudflare.com:8443/", "https://a@comics.dreamstreamstudio.ai/", "about:config",
                     "javascript:void(0)"] {
            XCTAssertFalse(PersonCheckRules.allows(try XCTUnwrap(URL(string: text))), text)
        }
    }
}
#endif
