#if DEBUG
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import ComicKit

final class SignedInAPITests: XCTestCase {
    private typealias Fixture = AccountFixture
    private let otherID = "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee"

    private func handoffRoute(_ steps: ScriptedTransport.Step...) -> ScriptedTransport.Route {
        .init(method: "POST", host: DreamStreamHosts.apiHost, path: "/api/auth/handoff", steps: steps)
    }

    private func refresh(_ steps: ScriptedTransport.Step...) -> ScriptedTransport.Route {
        .init(method: "POST", host: Fixture.service, path: Fixture.refreshRoute, steps: steps)
    }

    private func signInURL(sn: String) -> String {
        "https://comics.dreamstreamstudio.ai/auth/callback?token_hash=hash-1&type=magiclink&next=%2F&sn=\(sn)"
    }

    func testMyComicsAreThePersonsOwnWithTheirStages() async throws {
        let projects = """
        [{"id":"\(Fixture.comicID)","name":"Paper Boat","is_public":true,"updated_at":"2026-12-20T09:41:07.123456+00:00",
          "pages":4,"drawn":4,"cover":"u/\(Fixture.userID)/cover.webp","slug":"AbCdEfGhIjKlMnOp1"},
         {"id":"\(otherID)","name":"  ","is_public":false,"updated_at":"2026-12-19T09:00:00+00:00",
          "pages":12,"drawn":null,"cover":null},
         {"id":"not-an-id","name":"Dropped","updated_at":"2026-12-19T09:00:00+00:00"}]
        """
        let stages = """
        [{"project_id":"\(otherID)","listing":{"activity":{"v":1,"attention":"plan","working":false,"finished":[],
          "stage":{"v":1,"stage":"draw","done":["story","style","plan"],"pages":12,"planned":12,"drawn":9,"current":9,
                   "outOfDate":0,"drawing":0,"withheld":0,"failed":0,"looks":0,"paused":false,"next":"draw_rest"}}}}]
        """
        let transport = KeptRequestsTransport([
            .init(host: Fixture.service, path: "/rest/v1/projects", steps: [.respond(200, json: projects)]),
            .init(host: Fixture.service, path: "/rest/v1/comic_docs", steps: [.respond(200, json: stages)])
        ])
        let comics = try await Fixture.api(transport, MemoryTokenStore(Fixture.tokens())).myComics()
        XCTAssertEqual(comics.map(\.title), ["Untitled comic", "Paper Boat"], "what needs the person comes first")
        XCTAssertEqual(comics[0].spokenLabel, "Untitled comic. Needs you. Drawing, 9 of 12 pages drawn.")
        XCTAssertEqual(comics[1].spokenLabel, "Paper Boat. Published, All 4 pages drawn.")
        XCTAssertEqual(comics[1].studioPath, "/?view=studio&id=\(Fixture.comicID)")
        XCTAssertEqual(comics[0].attention, .plan)
        XCTAssertEqual(comics[1].link?.path, "/c/AbCdEfGhIjKlMnOp1")
        let sent = try XCTUnwrap(transport.requests.first { $0.url?.path == "/rest/v1/projects" })
        XCTAssertEqual(sent.queryValue("user_id"), "eq.\(Fixture.userID)")
        XCTAssertEqual(sent.value(forHTTPHeaderField: "Authorization"), "Bearer \(Fixture.accessToken())")
    }

    func testASeriesReadsAsOneAndAClassicComicShowsItsFirstPicture() async throws {
        let projects = """
        [{"id":"\(Fixture.comicID)","name":"Harbour","is_public":true,"updated_at":"2026-12-20T09:41:07+00:00",
          "pages":0,"drawn":0,"cover":null},
         {"id":"\(otherID)","name":"Old One","updated_at":"2026-12-19T09:00:00+00:00",
          "cover":" ","panel":"u/me/panel.png","page":"u/me/page.png"}]
        """
        let stages = """
        [{"project_id":"\(Fixture.comicID)","listing":{"activity":{"v":1,"attention":null,"working":false,
          "set":{"kind":"series","count":3}}}}]
        """
        let transport = KeptRequestsTransport([
            .init(host: Fixture.service, path: "/rest/v1/projects", steps: [.respond(200, json: projects)]),
            .init(host: Fixture.service, path: "/rest/v1/comic_docs", steps: [.respond(200, json: stages)])
        ])
        let comics = try await Fixture.api(transport, MemoryTokenStore(Fixture.tokens())).myComics()
        XCTAssertEqual(comics.map(\.spokenLabel), ["Harbour. Series, 3 issues.", "Old One. Open to see."])
        XCTAssertEqual(comics.map(\.cover), [nil, "u/me/panel.png"])
        let select = transport.requests.first { $0.url?.path == "/rest/v1/projects" }?.queryValue("select")
        XCTAssertEqual(select?.contains("page:state->pageStudio->pages->0->>imageId"), true)
        XCTAssertEqual(select?.contains("slug:state->>shareSlug"), true)
    }

    func testAnIssueOfASeriesIsKnownAsOne() async throws {
        func isIssue(_ rows: String, status: Int = 200) async throws -> Bool? {
            let projects = #"[{"id":"\#(Fixture.comicID)","name":"Paper Boat","updated_at":"2026-12-20T09:41:07+00:00"}]"#
            let transport = KeptRequestsTransport([
                .init(host: Fixture.service, path: "/rest/v1/projects", steps: [.respond(200, json: projects)]),
                .init(host: Fixture.service, path: "/rest/v1/comic_docs", steps: [.respond(status, json: rows)])
            ])
            let comic = try await Fixture.api(transport, MemoryTokenStore(Fixture.tokens())).myComics().first
            return try XCTUnwrap(comic).isIssue
        }
        func listing(_ listing: String) -> String { #"[{"project_id":"\#(Fixture.comicID)","listing":\#(listing)}]"# }
        let cases: [(String, Bool?)] = [
            (listing(#"{"activity":{"v":1,"series":{"setId":"set-1","n":2}}}"#), true),
            (listing(#"{"activity":{"v":1,"series":"a later shape"}}"#), true),
            (listing(#"{"activity":{"v":1}}"#), false),
            (listing(#"{"activity":{"v":1,"series":null}}"#), false),
            (listing(#"{"plan":"draft"}"#), false),
            ("[]", false),
            (listing(#"{"activity":{"v":1,"set":{"kind":"a later kind"}}}"#), nil),
            (listing(#"{"activity":{"v":2}}"#), nil),
            (listing(#""unreadable""#), nil)
        ]
        for (rows, expected) in cases {
            let answer = try await isIssue(rows)
            XCTAssertEqual(answer, expected, rows)
        }
        let unread = try await isIssue("{}", status: 400)
        XCTAssertNil(unread, "Without the second read nobody knows.")
    }

    // MARK: Deleting a comic

    private func deletion(_ steps: ScriptedTransport.Step...) -> ScriptedTransport.Route {
        .init(method: "DELETE", host: Fixture.service, path: "/rest/v1/projects", steps: steps)
    }

    func testDeletingNamesTheComicAndThePerson() async throws {
        let transport = KeptRequestsTransport([deletion(.respond(200, json: #"[{"id":"\#(Fixture.comicID)"}]"#))])
        try await Fixture.api(transport, MemoryTokenStore(Fixture.tokens()))
            .deleteComic(Fixture.comicID, of: Fixture.userID)
        XCTAssertEqual(transport.requests.count, 1)
        let sent = try XCTUnwrap(transport.requests.first)
        XCTAssertEqual(sent.httpMethod, "DELETE")
        XCTAssertEqual(sent.queryValue("id"), "eq.\(Fixture.comicID)")
        XCTAssertEqual(sent.queryValue("user_id"), "eq.\(Fixture.userID)")
        XCTAssertEqual(sent.queryValue("select"), "id", "What was in the comic does not come back.")
        XCTAssertEqual(sent.value(forHTTPHeaderField: "Prefer"), "return=representation")
        XCTAssertNil(sent.httpBody)
    }

    func testAnEmptyAnswerDeletedNothing() async {
        for answer in ["[]", #"[{"id":"\#(otherID)"}]"#, "{}", ""] {
            let transport = KeptRequestsTransport([deletion(.respond(200, json: answer))])
            let error = await thrown {
                try await Fixture.api(transport, MemoryTokenStore(Fixture.tokens()))
                    .deleteComic(Fixture.comicID, of: Fixture.userID)
            }
            XCTAssertEqual(error.map(SignedInAPI.isRefusedDeletion), false, answer)
            XCTAssertEqual(transport.requests.count, 1, answer)
        }
    }

    func testADeletionIsSentOnce() async {
        let steps: [(ScriptedTransport.Step, isRefused: Bool)] = [
            (.respond(500), true), (.respond(403), true), (.respond(503), false), (.fail(.timedOut), false),
            (.fail(.notConnectedToInternet), false)
        ]
        for (step, isRefused) in steps {
            let transport = KeptRequestsTransport([deletion(step)])
            let error = await thrown {
                try await Fixture.api(transport, MemoryTokenStore(Fixture.tokens()))
                    .deleteComic(Fixture.comicID, of: Fixture.userID)
            }
            XCTAssertEqual(error.map(SignedInAPI.isRefusedDeletion), isRefused)
            XCTAssertEqual(transport.requests.count, 1, "An answer that was lost may have been a yes.")
        }
    }

    func testARefusedDeletionIsAskedAgainOnlyWithARenewedSession() async throws {
        let gone = #"[{"id":"\#(Fixture.comicID)"}]"#
        let transport = KeptRequestsTransport([
            deletion(.respond(401, json: "{}"), .respond(200, json: gone)),
            refresh(.respond(200, json: Fixture.sessionJSON()))
        ])
        try await Fixture.api(transport, MemoryTokenStore(Fixture.tokens()))
            .deleteComic(Fixture.comicID, of: Fixture.userID)
        XCTAssertEqual(transport.requests.map(\.httpMethod), ["DELETE", "POST", "DELETE"])
        XCTAssertEqual(transport.requests.last?.queryValue("user_id"), "eq.\(Fixture.userID)")
    }

    func testNothingIsSentForSomebodyElseOrForNoComic() async {
        let transport = KeptRequestsTransport([deletion(.respond(200, json: "[]"))])
        let api = Fixture.api(transport, MemoryTokenStore(Fixture.tokens()))
        let other = await thrown { try await api.deleteComic(Fixture.comicID, of: self.otherID) }
        XCTAssertEqual(other as? AccountKeeper.Ending, .signedOut)
        let none = await thrown { try await api.deleteComic("", of: Fixture.userID) }
        XCTAssertNotNil(none)
        XCTAssertTrue(transport.requests.isEmpty)
    }

    func testWhatWaitsIsNamedWhenThisVersionKnowsIt() async throws {
        func waits(_ listing: String) async throws -> (needsYou: Bool, attention: ComicAttention?)? {
            let projects = #"[{"id":"\#(Fixture.comicID)","name":"Paper Boat","updated_at":"2026-12-20T09:41:07+00:00"}]"#
            let stages = #"[{"project_id":"\#(Fixture.comicID)","listing":\#(listing)}]"#
            let transport = KeptRequestsTransport([
                .init(host: Fixture.service, path: "/rest/v1/projects", steps: [.respond(200, json: projects)]),
                .init(host: Fixture.service, path: "/rest/v1/comic_docs", steps: [.respond(200, json: stages)])
            ])
            let comic = try await Fixture.api(transport, MemoryTokenStore(Fixture.tokens())).myComics().first
            return comic.map { ($0.needsYou, $0.attention) }
        }
        let cases: [(String, Bool, ComicAttention?)] = [
            (#"{"activity":{"v":1,"attention":"render_failed"}}"#, true, .renderFailed),
            (#"{"activity":{"v":1,"attention":"a_later_kind"}}"#, true, nil),
            (#"{"activity":{"v":1,"attention":null}}"#, false, nil),
            (#"{"gate":"open","draft":"interrupted"}"#, true, .approval),
            (#"{"draft":"interrupted"}"#, true, .interrupted),
            (#"{"plan":"draft","lastCard":"plan"}"#, true, .plan),
            (#"{"plan":"draft","lastCard":"options"}"#, false, nil)
        ]
        for (listing, needsYou, attention) in cases {
            let comic = try await waits(listing)
            XCTAssertEqual(comic?.needsYou, needsYou, listing)
            XCTAssertEqual(comic?.attention, attention, listing)
        }
    }

    func testAnOldQuestionOnAPublishedComicWaitsForNobody() async throws {
        func waits(_ attention: String, done: String, stage: String, isPublished: Bool) async throws -> Bool? {
            let projects = #"[{"id":"\#(Fixture.comicID)","name":"Paper Boat","updated_at":"2026-12-20T09:41:07+00:00"}]"#
            let stages = """
            [{"project_id":"\(Fixture.comicID)","listing":{"activity":{"v":1,"attention":"\(attention)","working":false,
              "stage":{"v":1,"stage":"\(stage)","done":[\(done)],"pages":4,"planned":4,"drawn":4,"current":4,"outOfDate":0,
                       "drawing":0,"withheld":0,"failed":0,"looks":0,"paused":false,"next":"answer_director"}}}}]
            """
            let transport = KeptRequestsTransport([
                .init(host: Fixture.service, path: "/rest/v1/projects", steps: [.respond(200, json: projects)]),
                .init(host: Fixture.service, path: "/rest/v1/comic_docs", steps: [.respond(200, json: stages)])
            ])
            let comic = try await Fixture.api(transport, MemoryTokenStore(Fixture.tokens())).myComics().first
            XCTAssertEqual(comic?.stage?.isPublished, isPublished, "the stage reads")
            return comic?.needsYou
        }
        let drawn = #""story","style","plan","draw""#
        let published = drawn + #","publish""#
        let old = try await waits("question", done: published, stage: "publish", isPublished: true)
        XCTAssertEqual(old, false)
        let open = try await waits("question", done: drawn, stage: "publish", isPublished: false)
        XCTAssertEqual(open, true)
        let approval = try await waits("approval", done: published, stage: "publish", isPublished: true)
        XCTAssertEqual(approval, true, "a paid step still waits for its approval")
    }

    func testARenewedSessionThatOwesItsCodeIsNotSignedIn() async throws {
        // The person removed the authenticator app this session was verified with, and kept another.
        let factor = #"[{"id":"factor-2","status":"verified","factor_type":"totp"}]"#
        let transport = KeptRequestsTransport([refresh(.respond(200, json: Fixture.sessionJSON(factors: factor)))])
        let store = MemoryTokenStore(Fixture.tokens(aal: "aal2", endsIn: 10, factors: [.init(id: "factor-2")]))
        let api = Fixture.api(transport, store)
        let error = await thrown { try await api.publicProfile() }
        XCTAssertEqual(error as? AccountKeeper.Ending, .signedOut)
        let kept = await api.keeper.kept
        XCTAssertEqual(kept?.owesCode, true, "the session is still there, and the code step can finish it")
    }

    func testMyComicsStandWithoutTheirStages() async throws {
        let projects = #"[{"id":"\#(Fixture.comicID)","name":"Paper Boat","updated_at":"2026-12-20T09:41:07+00:00"}]"#
        let transport = KeptRequestsTransport([
            .init(host: Fixture.service, path: "/rest/v1/projects",
                  steps: [.fail(.timedOut), .respond(503), .respond(200, json: projects)]),
            .init(host: Fixture.service, path: "/rest/v1/comic_docs",
                  steps: [.respond(400, json: #"{"code":"42703","message":"column does not exist"}"#)])
        ])
        let comics = try await Fixture.api(transport, MemoryTokenStore(Fixture.tokens())).myComics()
        XCTAssertEqual(comics.map(\.word), ["Open to see"])
        XCTAssertNil(comics.first?.progress)
    }

    func testWhatWaitedStillWaitsWhenTheStagesAreMissing() async throws {
        let projects = """
        [{"id":"\(otherID)","name":"Night Market","updated_at":"2026-12-21T09:41:07+00:00"},
         {"id":"\(Fixture.comicID)","name":"Paper Boat","updated_at":"2026-12-20T09:41:07+00:00"}]
        """
        let series = try JSONDecoder().decode(ComicSet.self, from: Data(#"{"kind":"series","count":3}"#.utf8))
        let before = [
            MyComic(id: Fixture.comicID, name: "Paper Boat", updatedAt: Date(), isIssue: false, needsYou: true,
                    attention: .approval, isWorking: true),
            MyComic(id: otherID, name: "Night Market", updatedAt: Date(), set: series, isIssue: false),
            MyComic(id: "cccccccc-bbbb-4ccc-8ddd-eeeeeeeeeeee", name: "Gone", updatedAt: Date(), needsYou: true)
        ]
        func read(_ stages: ScriptedTransport.Step) async throws -> [MyComic] {
            let transport = KeptRequestsTransport([
                .init(host: Fixture.service, path: "/rest/v1/projects", steps: [.respond(200, json: projects)]),
                .init(host: Fixture.service, path: "/rest/v1/comic_docs", steps: [stages])
            ])
            return try await Fixture.api(transport, MemoryTokenStore(Fixture.tokens())).myComics(after: before)
        }
        let without = try await read(.respond(500))
        XCTAssertEqual(without.map(\.name), ["Paper Boat", "Night Market"], "What waits still comes first.")
        XCTAssertEqual(MyComic.needingYou(without), 1)
        XCTAssertEqual(without.first?.attention, .approval)
        XCTAssertEqual(without.last?.set, series)
        XCTAssertFalse(without.contains(where: \.isWorking), "Nobody knows what goes on now.")
        XCTAssertFalse(without.contains(where: \.canBeDeleted))
        let with = try await read(.respond(200, json: "[]"))
        XCTAssertEqual(MyComic.needingYou(with), 0, "An answer that names nothing is an answer.")
    }

    func testAReadOutlastsABusyRenewal() async throws {
        // Hours later the session has run out, and the account service is busy as the app opens.
        let transport = KeptRequestsTransport([
            refresh(.respond(503), .fail(.networkConnectionLost), .respond(200, json: Fixture.sessionJSON())),
            .init(host: Fixture.service, path: "/rest/v1/profiles",
                  steps: [.respond(200, json: #"[{"username":"mira_draws"}]"#)])
        ])
        let name = try await Fixture.api(transport, MemoryTokenStore(Fixture.tokens(endsIn: -5))).publicProfile()?.username
        XCTAssertEqual(name, "mira_draws")
        XCTAssertEqual(transport.requests.count, 4)
    }

    func testARefusedReadIsAskedAgainWithARenewedSession() async throws {
        let transport = KeptRequestsTransport([
            .init(host: Fixture.service, path: "/rest/v1/profiles",
                  steps: [.respond(401, json: "{}"), .respond(200, json: #"[{"username":"mira_draws"}]"#)]),
            refresh(.respond(200, json: Fixture.sessionJSON()))
        ])
        let name = try await Fixture.api(transport, MemoryTokenStore(Fixture.tokens())).publicProfile()?.username
        XCTAssertEqual(name, "mira_draws")
        XCTAssertEqual(transport.requests.count, 3)
    }

    func testAnEndedSessionIsToldApartFromATroubledServer() async {
        let route = ScriptedTransport.Route(host: Fixture.service, path: "/rest/v1/profiles",
                                            steps: [.respond(401, json: "{}")])
        let gone = #"{"code":403,"error_code":"session_not_found","msg":"Session not found"}"#
        let ended = Fixture.api(KeptRequestsTransport([route, refresh(.respond(403, json: gone))]),
                                MemoryTokenStore(Fixture.tokens()))
        let first = await thrown { try await ended.publicProfile() }
        XCTAssertEqual(first as? AccountKeeper.Ending, .signedOut)

        let store = MemoryTokenStore(Fixture.tokens())
        let troubled = Fixture.api(
            KeptRequestsTransport([route, refresh(.respond(200, json: Fixture.sessionJSON()))]), store)
        let second = await thrown { try await troubled.publicProfile() }
        XCTAssertEqual((second as? APIFailure)?.status, 401)
        XCTAssertNotNil(store.load())
    }

    func testHandoffSendsTheNonceAndAnAllowedPathOnce() async throws {
        let transport = KeptRequestsTransport([
            handoffRoute(.respond(200, json: #"{"ok":true,"url":"\#(signInURL(sn: "nonce-1"))"}"#))
        ])
        let api = Fixture.api(transport, MemoryTokenStore(Fixture.tokens()))
        let answer = await api.handoff(.init(nonce: "nonce-1", path: "/?view=studio&id=\(Fixture.comicID)"))
        XCTAssertEqual(answer, .url(try XCTUnwrap(URL(string: signInURL(sn: "nonce-1")))))
        let sent = try XCTUnwrap(transport.requests.first)
        XCTAssertNil(sent.value(forHTTPHeaderField: "Origin"))
        XCTAssertEqual(sent.sentJSON, [
            "to": "comics", "sn": "nonce-1", "path": "/?view=studio&id=\(Fixture.comicID)"
        ] as NSDictionary)
    }

    func testHandoffAnswersWhenItCannotSignIn() async {
        let request = StudioHandoffRequest(nonce: "nonce-1", path: "/")
        let refusals: [ScriptedTransport.Step] = [
            .respond(503, json: #"{"ok":false,"code":"unavailable","message":"x"}"#),
            .respond(200, json: #"{"ok":true,"url":"\#(signInURL(sn: "other"))"}"#),
            .respond(200, json: #"{"ok":true,"url":"https://example.com/auth/callback?token_hash=h&sn=nonce-1"}"#),
            .fail(.networkConnectionLost)
        ]
        for step in refusals {
            let transport = KeptRequestsTransport([handoffRoute(step)])
            let answer = await Fixture.api(transport, MemoryTokenStore(Fixture.tokens())).handoff(request)
            XCTAssertEqual(answer, .unavailable)
            XCTAssertEqual(transport.requests.count, 1, "it is never sent twice")
        }
        let nobody = await Fixture.api(KeptRequestsTransport([]), MemoryTokenStore()).handoff(request)
        XCTAssertEqual(nobody, .signedOut)
        let owing = MemoryTokenStore(Fixture.tokens(factors: [.init(id: "f")]))
        let half = KeptRequestsTransport([])
        let halfway = await Fixture.api(half, owing).handoff(request)
        XCTAssertEqual(halfway, .signedOut)
        XCTAssertTrue(half.requests.isEmpty, "a session that owes its code asks for nothing")
    }

    func testHandoffPaths() {
        for path in ["/", "/?view=dashboard", "/?view=gallery", "/?view=settings",
                     "/?view=studio&id=\(Fixture.comicID)"] {
            XCTAssertEqual(HandoffPath.allowed(path), path)
        }
        for path in ["", "//example.com", "/?view=auth", "/?view=studio&id=1", "/?view=studio&id=\(Fixture.comicID)&x=1"] {
            XCTAssertEqual(HandoffPath.allowed(path), "/")
        }
    }

    func testCoversComeFromTheSignedAddressWithoutTheSession() async throws {
        let transport = KeptRequestsTransport([
            .init(host: DreamStreamHosts.apiHost, path: "/api/system/image-url",
                  steps: [.respond(200, json: #"{"url":"https://art.example.com/cover.webp?token=t","expiresIn":300}"#)]),
            .init(host: "art.example.com", path: "/cover.webp", steps: [.respond(200, json: "art")])
        ])
        let data = try await Fixture.api(transport, MemoryTokenStore(Fixture.tokens())).cover("u/me/cover a+b.webp")
        XCTAssertEqual(data, Data("art".utf8))
        XCTAssertEqual(transport.requests[0].queryValue("path"), "u/me/cover a+b.webp")
        XCTAssertNil(transport.requests[1].value(forHTTPHeaderField: "Authorization"))
    }

    func testKeepingAnAccountThatWasSetToBeDeleted() async throws {
        let scheduled = #"{"available":true,"state":"scheduled","purgeAfter":"2027-01-09T23:30:00.000Z","keptPrivate":2}"#
        let transport = KeptRequestsTransport([
            .init(host: DreamStreamHosts.apiHost, path: "/api/account/deletion", steps: [.respond(200, json: scheduled)]),
            .init(method: "POST", host: DreamStreamHosts.apiHost, path: "/api/account/deletion/cancel", steps: [
                .respond(200, json: #"{"available":true,"state":"none","planEnded":true}"#),
                .respond(409, json: #"{"error":{"code":"PURGING","message":"x"}}"#)
            ])
        ])
        let api = Fixture.api(transport, MemoryTokenStore(Fixture.tokens()))
        let status = try await api.deletion()
        XCTAssertTrue(status.needsAnswer)
        XCTAssertEqual(status.title, "Your account is set to be deleted on January 9, 2027")
        XCTAssertTrue(status.message.contains("Your 2 classic comics"))
        guard case .kept(let kept) = try await api.keepAccount() else { return XCTFail("The account is kept.") }
        XCTAssertTrue(kept.keptMessage.contains("Your plan ended"))
        let late = try await api.keepAccount()
        XCTAssertEqual(late, .tooLate)
    }

    func testADeletionWithoutItsDateReadsAsNone() throws {
        let data = Data(#"{"available":true,"state":"scheduled"}"#.utf8)
        XCTAssertFalse(try JSONDecoder().decode(AccountDeletion.self, from: data).needsAnswer)
    }
}
#endif
