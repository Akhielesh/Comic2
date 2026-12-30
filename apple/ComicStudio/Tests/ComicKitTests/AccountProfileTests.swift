#if DEBUG
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import ComicKit

private extension SignedInAPI {
    /// As Mira, who is signed in.
    func saveProfile(_ fields: ProfileFields, over saved: ProfileFields) async throws -> ProfileSave {
        try await saveProfile(fields, over: saved, for: AccountFixture.userID)
    }
}

final class AccountProfileTests: XCTestCase {
    private typealias Fixture = AccountFixture

    private let saved = ProfileFields(name: "Mira Vale", username: "mira_draws")
    private let taken = #"{"code":"23505","details":null,"hint":null,"message":"duplicate key value"}"#
    private let renamed = #"{"ok":true,"name":"Mira V","stream":false}"#

    private func route(_ method: String, _ path: String, _ steps: [ScriptedTransport.Step],
                       host: String = "dreamstreamstudio.ai") -> ScriptedTransport.Route {
        .init(method: method, host: host, path: path, steps: steps)
    }

    /// The two writes, and a renewal for a refused token.
    private func transport(username: ScriptedTransport.Step..., name: ScriptedTransport.Step...) -> KeptRequestsTransport {
        KeptRequestsTransport([
            route("PATCH", "/rest/v1/profiles", username.isEmpty ? [.respond(500)] : username, host: Fixture.service),
            route("PATCH", "/api/account/name", name.isEmpty ? [.respond(500)] : name),
            route("POST", Fixture.refreshRoute, [.respond(200, json: Fixture.sessionJSON())], host: Fixture.service)
        ])
    }

    private func api(_ transport: KeptRequestsTransport) -> SignedInAPI {
        Fixture.api(transport, MemoryTokenStore(Fixture.tokens()))
    }

    // MARK: Rules

    func testTheNameIsCleanedAsOnTheWeb() {
        XCTAssertEqual(ProfileFields.cleanedName("  Mira \n\t  Vale\u{7F} "), "Mira Vale")
        XCTAssertEqual(ProfileFields.cleanedName("Mira\r\nVale"), "Mira Vale")
        XCTAssertEqual(ProfileFields.cleanedName("Jose\u{301}").unicodeScalars.count, 4, "NFC, as the web sends it")
        XCTAssertEqual(ProfileFields.cleanedName(" \u{A0}\u{FEFF} "), "")
        XCTAssertEqual(ProfileFields.cleanedName(String(repeating: "a", count: 41)).count, 40)
        XCTAssertEqual(ProfileFields.cleanedName(String(repeating: "a", count: 39) + " b"),
                       String(repeating: "a", count: 39), "no space is left at the cut")
        XCTAssertEqual(ProfileFields.cleanedName(String(repeating: "a", count: 39) + "😀"),
                       String(repeating: "a", count: 39), "never half of a character")
    }

    func testWhatHasToBePutRightFirst() {
        func problem(_ name: String, _ username: String) -> ProfileProblem? {
            ProfileFields(name: name, username: username).problem(over: saved)
        }
        XCTAssertNil(problem("Mira Vale", "mira_draws"))
        XCTAssertNil(problem("M", " Mira_2 "))
        XCTAssertEqual(problem("  ", "mira_draws"), ProfileProblem(field: .name, message: "Add your name."))
        XCTAssertEqual(problem("Mira", " "), ProfileProblem(field: .username, message: "Add a username."))
        for wrong in ["mi", "mira draws", "mira-draws", "míra", String(repeating: "m", count: 21)] {
            XCTAssertEqual(problem("Mira", wrong), .usernameRule, wrong)
        }
        XCTAssertEqual(ProfileProblem.usernameRule.message, "Use 3–20 letters, numbers or underscores.")
    }

    func testAnOldUsernameIsAskedAboutOnlyWhenItChanges() {
        let old = ProfileFields(name: "Mira", username: "mira.draws")
        XCTAssertNil(ProfileFields(name: "Mira Vale", username: "mira.draws").problem(over: old))
        XCTAssertEqual(ProfileFields(name: "Mira", username: "mira.paints").problem(over: old), .usernameRule)
    }

    func testWhatCountsAsAChange() {
        XCTAssertFalse(ProfileFields(name: " Mira  Vale ", username: "mira_draws ").isChanged(from: saved))
        XCTAssertTrue(ProfileFields(name: "Mira Vale", username: "Mira_draws").isChanged(from: saved))
        XCTAssertTrue(ProfileFields(name: "Mira", username: "mira_draws").isChanged(from: saved))
        let long = ProfileFields(name: String(repeating: "a", count: 60), username: "mira_draws")
        XCTAssertFalse(ProfileFields(name: ProfileFields.limitedName(long.name), username: "mira_draws")
            .isChanged(from: long), "a name from before the limit is not sent by itself")
    }

    func testTheFieldsStartFromWhatTheAccountHas() {
        let person = AccountUser(id: "a", email: "mira@example.com", username: "old", firstName: "Mira", lastName: "Vale")
        XCTAssertEqual(ProfileFields(person, username: "mira_draws"), saved)
        XCTAssertEqual(ProfileFields(person.with(name: "Mimi"), username: nil), ProfileFields(name: "Mimi", username: "old"))
        XCTAssertEqual(ProfileFields(AccountUser(id: "a", email: "mira@example.com"), username: "mira"),
                       ProfileFields(name: "mira", username: "mira"), "the @name stands in, the address never does")
        XCTAssertEqual(ProfileFields(AccountUser(id: "a", email: "mira@example.com"), username: nil),
                       ProfileFields(name: "", username: ""))
    }

    func testAProblemIsAboutTheTextThatWasRefused() {
        let refused = ProfileFields(name: "Mira V", username: "taken")
        XCTAssertTrue(ProfileFields(name: "Mira", username: "taken").holds(.username, asIn: refused))
        XCTAssertFalse(saved.holds(.username, asIn: refused), "their own username is not the taken one")
        XCTAssertTrue(ProfileFields(name: "Mira V", username: "mira").holds(.name, asIn: refused))
        XCTAssertFalse(saved.holds(.name, asIn: refused))
    }

    func testARenamedPersonKeepsEverythingElse() {
        let person = AccountUser(id: "a", email: "mira@example.com", isEmailConfirmed: false, username: "mira",
                                 firstName: "Mira", lastName: "Vale", displayName: "Mira Vale", avatarURL: photo,
                                 providers: ["google"], factors: [.init(id: "f")])
        XCTAssertEqual(person.with(), person)
        XCTAssertEqual(person.with(avatarURL: nil).with(avatarURL: photo), person)
        XCTAssertNil(person.with(avatarURL: nil).avatarURL)
        XCTAssertEqual(person.with(name: "Ana Maria Vale", username: "ana"),
                       AccountUser(id: "a", email: "mira@example.com", isEmailConfirmed: false, username: "ana",
                                   firstName: "Ana", lastName: "Maria Vale", displayName: "Ana Maria Vale",
                                   avatarURL: photo, providers: ["google"], factors: [.init(id: "f")]))
        XCTAssertNil(person.with(name: "Ana").lastName)
        XCTAssertEqual(person.with(name: "Ana").shownName, "Ana")
    }

    // MARK: Saving

    func testOnlyWhatChangedIsSent() async throws {
        let both = transport(username: .respond(200, json: #"[{"username":"mira_v"}]"#), name: .respond(200, json: renamed))
        let save = try await api(both).saveProfile(ProfileFields(name: " Mira  V ", username: " mira_v "), over: saved)
        XCTAssertEqual(save, ProfileSave(fields: ProfileFields(name: "Mira V", username: "mira_v")))
        XCTAssertEqual(both.requests.map(\.httpMethod), ["PATCH", "PATCH"])

        let username = try XCTUnwrap(both.requests.first)
        XCTAssertEqual(username.url?.path, "/rest/v1/profiles", "the @name goes first, as on the web")
        XCTAssertEqual(username.queryValue("id"), "eq." + Fixture.userID)
        XCTAssertEqual(username.queryValue("select"), "username")
        XCTAssertEqual(username.sentJSON, ["username": "mira_v"] as NSDictionary, "no photo, no consent")
        XCTAssertEqual(username.value(forHTTPHeaderField: "Prefer"), "return=representation")
        XCTAssertEqual(username.value(forHTTPHeaderField: "apikey"), ComicCatalogAPI.anonymousKey)

        let name = try XCTUnwrap(both.requests.last)
        XCTAssertEqual(name.url?.absoluteString, "https://dreamstreamstudio.ai/api/account/name")
        XCTAssertEqual(name.sentJSON, ["name": "Mira V"] as NSDictionary)
        XCTAssertEqual(name.value(forHTTPHeaderField: "Authorization"), "Bearer " + Fixture.accessToken())
        XCTAssertNil(name.value(forHTTPHeaderField: "apikey"))

        let nameOnly = transport(name: .respond(200, json: renamed))
        _ = try await api(nameOnly).saveProfile(ProfileFields(name: "Mira V", username: "mira_draws"), over: saved)
        XCTAssertEqual(nameOnly.requests.map { $0.url?.path }, ["/api/account/name"])
        let usernameOnly = transport(username: .respond(200, json: #"[{"username":"mira_v"}]"#))
        _ = try await api(usernameOnly).saveProfile(ProfileFields(name: "Mira Vale", username: "mira_v"), over: saved)
        XCTAssertEqual(usernameOnly.requests.map { $0.url?.path }, ["/rest/v1/profiles"])
        let nothing = transport()
        _ = try await api(nothing).saveProfile(saved, over: saved)
        XCTAssertTrue(nothing.requests.isEmpty)
    }

    func testATakenUsernameStopsThere() async throws {
        let transport = transport(username: .respond(409, json: taken), name: .respond(200, json: renamed))
        let save = try await api(transport).saveProfile(ProfileFields(name: "Mira V", username: "taken"), over: saved)
        XCTAssertEqual(save, ProfileSave(fields: saved, problem: .usernameTaken))
        XCTAssertEqual(save.problem?.message, "That username is taken.")
        XCTAssertEqual(transport.requests.count, 1, "the name is not sent after it")
    }

    func testAUsernameNobodyHasIsNotCalledSaved() async throws {
        for step in [ScriptedTransport.Step.respond(200, json: "[]"), .respond(403), .respond(200, json: "{}")] {
            let save = try await api(transport(username: step))
                .saveProfile(ProfileFields(name: "Mira Vale", username: "mira_v"), over: saved)
            XCTAssertEqual(save, ProfileSave(fields: saved, problem: ProfileProblem(
                field: .username, message: "Couldn’t save your username right now. Try again."
            )))
        }
        let refused = try await api(transport(username: .respond(400, json: #"{"code":"23514","message":"check"}"#)))
            .saveProfile(ProfileFields(name: "Mira Vale", username: "mira_v"), over: saved)
        XCTAssertEqual(refused.problem, .usernameRule)
    }

    func testANameThatIsNotSavedLeavesTheUsernameSaved() async throws {
        let transport = transport(username: .respond(200, json: #"[{"username":"mira_v"}]"#),
                                  name: .respond(500, json: #"{"error":{"message":"stack trace"}}"#))
        let save = try await api(transport).saveProfile(ProfileFields(name: "Mira V", username: "mira_v"), over: saved)
        XCTAssertEqual(save.fields, ProfileFields(name: "Mira Vale", username: "mira_v"))
        XCTAssertEqual(save.problem, ProfileProblem(
            field: .name,
            message: "Your username was saved, but not your name. Couldn’t save your name right now. Try again."
        ))
    }

    func testWhyTheNameWasNotSaved() async throws {
        func words(_ step: ScriptedTransport.Step) async throws -> String? {
            try await api(transport(name: step))
                .saveProfile(ProfileFields(name: "Mira V", username: "mira_draws"), over: saved).problem?.message
        }
        let told = try await words(.respond(400, json: #"{"error":{"message":"Add your name (1–40 characters)."}}"#))
        XCTAssertEqual(told, "Add your name (1–40 characters).", "the route's own words")
        let offline = try await words(.fail(.notConnectedToInternet))
        XCTAssertEqual(offline, "You’re offline. Your name wasn’t saved.")
        let dropped = try await words(.fail(.networkConnectionLost))
        XCTAssertEqual(dropped, "Couldn’t save your name right now. Try again.")
        let odd = try await words(.respond(200, json: #"{"ok":false}"#))
        XCTAssertEqual(odd, "Couldn’t save your name right now. Try again.")
    }

    func testARefusedTokenIsRenewedOnce() async throws {
        let transport = transport(name: .respond(401), .respond(200, json: renamed))
        let save = try await api(transport).saveProfile(ProfileFields(name: "Mira V", username: "mira_draws"), over: saved)
        XCTAssertNil(save.problem)
        XCTAssertEqual(transport.requests.map { $0.url?.path },
                       ["/api/account/name", Fixture.refreshRoute, "/api/account/name"])
    }

    /// Saves as Mira; somebody else signs in before a try is repeated.
    private func savedAsSomebodyElseSignsIn(_ fields: ProfileFields,
                                            _ transport: KeptRequestsTransport) async -> Error? {
        let keeper = Fixture.keeper(transport, MemoryTokenStore(Fixture.tokens()))
        let api = SignedInAPI(keeper: keeper, transport: transport, service: Fixture.client(transport),
                              sleep: { _ in await keeper.adopt(Fixture.somebodyElse) })
        return await thrown { try await api.saveProfile(fields, over: self.saved) }
    }

    func testANameIsNeverSavedForThePersonWhoSignsInNext() async {
        let ok = ScriptedTransport.Step.respond(200, json: renamed)
        let name = transport(name: .fail(.networkConnectionLost), ok)
        let first = await savedAsSomebodyElseSignsIn(ProfileFields(name: "Mira V", username: "mira_draws"), name)
        XCTAssertEqual(first as? AccountKeeper.Ending, .signedOut)
        XCTAssertEqual(name.requests.map { $0.value(forHTTPHeaderField: "Authorization") },
                       ["Bearer " + Fixture.accessToken()], "only as the one who pressed Save")

        let username = transport(username: .respond(503), .respond(200, json: #"[{"username":"mira_v"}]"#), name: ok)
        let second = await savedAsSomebodyElseSignsIn(ProfileFields(name: "Mira V", username: "mira_v"), username)
        XCTAssertEqual(second as? AccountKeeper.Ending, .signedOut)
        XCTAssertEqual(username.requests.map { $0.queryValue("id") }, ["eq." + Fixture.userID])
    }

    func testAnEndedSessionIsNotAProblemOfTheField() async {
        let error = await thrown {
            try await Fixture.api(self.transport(), MemoryTokenStore())
                .saveProfile(ProfileFields(name: "Mira V", username: "mira_draws"), over: self.saved)
        }
        XCTAssertEqual(error as? AccountKeeper.Ending, .signedOut)
    }

    // MARK: The photo

    private let photo = AvatarAddress.url(of: Fixture.userID + "/avatar-0c7c7f5e-1a2b-4c3d-8e4f-5a6b7c8d9e0f.jpeg")
    private let photoID = UUID(uuidString: "0C7C7F5E-1A2B-4C3D-8E4F-5A6B7C8D9E0F")!
    private let jpeg = Data([0xFF, 0xD8, 0xFF, 0xD9])

    private var uploadPath: String {
        "/storage/v1/object/comic-assets/" + Fixture.userID + "/avatar-0c7c7f5e-1a2b-4c3d-8e4f-5a6b7c8d9e0f.jpeg"
    }

    private func upload(_ steps: ScriptedTransport.Step...) -> KeptRequestsTransport {
        KeptRequestsTransport([
            route("POST", uploadPath, steps, host: Fixture.service),
            route("POST", Fixture.refreshRoute, [.respond(200, json: Fixture.sessionJSON())], host: Fixture.service)
        ])
    }

    func testThePublicProfileHasThePhoto() async throws {
        func profile(_ json: String) async throws -> PublicProfile? {
            try await api(KeptRequestsTransport([
                route("GET", "/rest/v1/profiles", [.respond(200, json: json)], host: Fixture.service)
            ])).publicProfile()
        }
        let transport = KeptRequestsTransport([
            route("GET", "/rest/v1/profiles", [
                .respond(200, json: #"[{"username":"mira_draws","avatar_url":"\#(photo.absoluteString)"}]"#)
            ], host: Fixture.service)
        ])
        let mira = try await api(transport).publicProfile()
        XCTAssertEqual(mira, PublicProfile(username: "mira_draws", avatarURL: photo))
        XCTAssertEqual(transport.requests.first?.queryValue("select"), "username,avatar_url")
        XCTAssertEqual(transport.requests.first?.queryValue("id"), "eq." + Fixture.userID)
        for none in ["null", #""""#, #""https://pictures.example.com/mira.jpeg""#] {
            let person = try await profile(#"[{"username":"mira_draws","avatar_url":\#(none)}]"#)
            XCTAssertEqual(person, PublicProfile(username: "mira_draws", avatarURL: nil), none)
        }
        let nobody = try await profile("[]")
        XCTAssertNil(nobody, "no row says nothing, not that the photo is gone")
    }

    func testANewPhotoGoesInThePersonsOwnFolder() async throws {
        let transport = upload(.respond(200, json: #"{"Key":"comic-assets/x"}"#))
        let url = try await api(transport).uploadAvatar(jpeg, named: photoID, for: Fixture.userID)
        XCTAssertEqual(url, photo)
        let sent = try XCTUnwrap(transport.requests.first)
        XCTAssertEqual(sent.httpMethod, "POST")
        XCTAssertEqual(sent.url?.path, uploadPath)
        XCTAssertEqual(sent.httpBody, jpeg)
        XCTAssertEqual(sent.value(forHTTPHeaderField: "Content-Type"), "image/jpeg")
        XCTAssertEqual(sent.value(forHTTPHeaderField: "Cache-Control"), "max-age=31536000")
        XCTAssertEqual(sent.value(forHTTPHeaderField: "x-upsert"), "false")
        XCTAssertEqual(sent.value(forHTTPHeaderField: "Authorization"), "Bearer " + Fixture.accessToken())
        XCTAssertEqual(sent.value(forHTTPHeaderField: "apikey"), ComicCatalogAPI.anonymousKey)
    }

    func testAPhotoIsUploadedOnce() async throws {
        let dropped = upload(.fail(.networkConnectionLost), .respond(200, json: "{}"))
        let error = await thrown { try await self.api(dropped).uploadAvatar(self.jpeg, named: self.photoID, for: Fixture.userID) }
        XCTAssertEqual(dropped.requests.count, 1, "whether the file is there is not known")
        XCTAssertEqual(try AvatarProblem(XCTUnwrap(error), isRemoving: false), .notSaved)

        let refused = upload(.respond(401), .respond(200, json: "{}"))
        _ = try await api(refused).uploadAvatar(jpeg, named: photoID, for: Fixture.userID)
        XCTAssertEqual(refused.requests.map { $0.url?.path }, [uploadPath, Fixture.refreshRoute, uploadPath],
                       "nothing was done with a refused token")
    }

    func testThePhotoIsSavedInTheProfile() async throws {
        let saved = transport(username: .respond(200, json: #"[{"avatar_url":"x"}]"#))
        try await api(saved).saveAvatar(url: photo, for: Fixture.userID)
        let sent = try XCTUnwrap(saved.requests.first)
        XCTAssertEqual(sent.httpMethod, "PATCH")
        XCTAssertEqual(sent.queryValue("id"), "eq." + Fixture.userID)
        XCTAssertEqual(sent.queryValue("select"), "avatar_url")
        XCTAssertEqual(sent.value(forHTTPHeaderField: "Prefer"), "return=representation")
        XCTAssertEqual(sent.sentJSON, ["avatar_url": photo.absoluteString] as NSDictionary, "nothing else of the profile")

        let removed = transport(username: .respond(200, json: #"[{"avatar_url":null}]"#))
        try await api(removed).saveAvatar(url: nil, for: Fixture.userID)
        XCTAssertEqual(removed.requests.first?.sentJSON, ["avatar_url": NSNull()] as NSDictionary)
    }

    func testAPhotoNoRowAnswersForIsNotSaved() async throws {
        for step in [ScriptedTransport.Step.respond(200, json: "[]"), .respond(403), .respond(204)] {
            let transport = transport(username: step)
            let error = await thrown { try await self.api(transport).saveAvatar(url: self.photo, for: Fixture.userID) }
            XCTAssertEqual(try AvatarProblem(XCTUnwrap(error), isRemoving: false), .notSaved)
        }
    }

    func testAPhotoIsNeverSavedForThePersonWhoSignsInNext() async {
        let transport = KeptRequestsTransport([
            route("POST", uploadPath, [.respond(200, json: "{}")], host: Fixture.service),
            route("PATCH", "/rest/v1/profiles", [.respond(503), .respond(200, json: #"[{"avatar_url":"x"}]"#)],
                  host: Fixture.service)
        ])
        let keeper = Fixture.keeper(transport, MemoryTokenStore(Fixture.tokens()))
        let api = SignedInAPI(keeper: keeper, transport: transport, service: Fixture.client(transport),
                              sleep: { _ in await keeper.adopt(Fixture.somebodyElse) })
        let first = await thrown { try await api.saveAvatar(url: self.photo, for: Fixture.userID) }
        XCTAssertEqual(first as? AccountKeeper.Ending, .signedOut)
        XCTAssertEqual(transport.requests.count, 1)
        let second = await thrown { try await api.uploadAvatar(self.jpeg, named: self.photoID, for: Fixture.userID) }
        XCTAssertEqual(second as? AccountKeeper.Ending, .signedOut)
        let third = await thrown { try await api.saveAvatar(url: nil, for: Fixture.userID) }
        XCTAssertEqual(third as? AccountKeeper.Ending, .signedOut)
        XCTAssertEqual(transport.requests.count, 1, "nothing goes to somebody else’s folder, or as them")
    }

    func testWhyAPhotoWasNotChanged() throws {
        XCTAssertEqual(try AvatarProblem(URLError(.notConnectedToInternet), isRemoving: false).message,
                       "You’re offline. Your photo wasn’t changed.")
        XCTAssertEqual(try AvatarProblem(URLError(.notConnectedToInternet), isRemoving: true), .offline)
        XCTAssertEqual(try AvatarProblem(URLError(.timedOut), isRemoving: true).message,
                       "Couldn’t remove your photo right now. Try again.")
        XCTAssertThrowsError(try AvatarProblem(AccountKeeper.Ending.signedOut, isRemoving: false))
        XCTAssertThrowsError(try AvatarProblem(CancellationError(), isRemoving: false))
        XCTAssertEqual(AvatarProblem.unreadable.message, "That picture can’t be used. Choose another one.")
    }

    // MARK: Reading

    private func reading(account: String, metadata: String = #"{"username":"old","first_name":"Old"}"#,
                         app: String = #"{"provider":"email","providers":["email"]}"#) -> KeptRequestsTransport {
        KeptRequestsTransport([
            route("GET", "/auth/v1/user", [.respond(200, json: """
            {"id":"\(Fixture.userID)","email":"new@example.com","email_confirmed_at":"2026-12-01T10:00:00Z",
             "user_metadata":\(metadata),"app_metadata":\(app),
             "factors":[{"id":"f1","factor_type":"totp","status":"verified"}]}
            """)], host: Fixture.service),
            route("GET", "/api/account/studios", [.respond(200, json: #"{"account":\#(account),"studios":[]}"#)])
        ])
    }

    func testThePersonIsReadUnderTheNameEveryStudioShows() async throws {
        let transport = reading(account: #"{"name":"Mira Vale","username":"mira_draws","plan":"x"}"#)
        let person = try await api(transport).person()
        XCTAssertEqual(person, AccountUser(id: Fixture.userID, email: "new@example.com", username: "mira_draws",
                                           firstName: "Mira", lastName: "Vale", displayName: "Mira Vale",
                                           providers: ["email"], factors: [.init(id: "f1")]))
        XCTAssertEqual(Set(transport.requests.compactMap { $0.url?.path }), ["/auth/v1/user", "/api/account/studios"])
        XCTAssertTrue(transport.requests.allSatisfy { ($0.httpMethod ?? "GET") == "GET" })
    }

    func testAUsernameStandingInForANameIsNotTakenAsOne() async throws {
        let person = try await api(reading(account: #"{"name":"mira_draws","username":"mira_draws"}"#, metadata: "{}")).person()
        XCTAssertNil(person.displayName)
        XCTAssertEqual(person.username, "mira_draws")
    }

    func testAUsernameTheServerCouldNotReadStaysTheKeptOne() async throws {
        let api = api(reading(account: #"{"name":"Mira Vale","username":null}"#))
        let early = try await api.person()
        XCTAssertEqual(early.username, "old", "the one from the sign-up, while no other is known")
        await api.keeper.take(Fixture.tokens().user.with(username: "mira_draws"))
        let person = try await api.person()
        XCTAssertEqual(person.username, "mira_draws")
        XCTAssertEqual(person.displayName, "Mira Vale")
    }

    func testAnAccountMadeWithGoogleOrAppleSaysSo() async throws {
        let account = #"{"name":"Mira","username":"mira"}"#
        func ways(_ app: String) async throws -> AccountUser {
            try await api(reading(account: account, app: app)).person()
        }
        let google = try await ways(#"{"provider":"email","providers":["email"],"dreamstream_google_sub":"1"}"#)
        XCTAssertEqual(google.providers, ["google", "email"])
        XCTAssertEqual(google.signInMethod, "Using Google")
        XCTAssertEqual(google.signInWay, "Google", "Profile’s row asks how you sign in")
        let apple = try await ways(#"{"provider":"email","dreamstream_apple_sub":"1"}"#)
        XCTAssertEqual(apple.signInMethod, "Using Sign in with Apple")
        XCTAssertEqual(apple.signInWay, "Sign in with Apple")
        let email = try await ways(#"{"provider":"email","providers":["email"],"dreamstream_google_sub":""}"#)
        XCTAssertEqual(email.signInMethod, "Using email")
        XCTAssertEqual(email.signInWay, "Email")
    }

    // MARK: The kept session

    func testTheKeptSessionTakesTheNewPersonOnly() async throws {
        let store = MemoryTokenStore(Fixture.tokens())
        let keeper = Fixture.keeper(transport(), store)
        let person = Fixture.tokens().user.with(name: "Mira V", username: "mira_v")
        await keeper.take(person)
        XCTAssertEqual(store.load()?.user, person)
        XCTAssertEqual(store.load()?.refresh, Fixture.tokens().refresh)
        XCTAssertEqual(store.load()?.access, Fixture.tokens().access)
        await keeper.take(person)
        XCTAssertEqual(store.saves, 1, "the same person is not written again")
        await keeper.take(AccountUser(id: "somebody-else"))
        XCTAssertEqual(store.load()?.user, person)
        await keeper.forget()
        await keeper.take(person)
        XCTAssertNil(store.load(), "signed out stays signed out")
    }

    func testTwoStepSignInTurnedOnElsewhereWaitsForTheNextRenewal() async {
        let store = MemoryTokenStore(Fixture.tokens())
        let keeper = Fixture.keeper(transport(), store)
        await keeper.take(AccountUser(id: Fixture.userID, factors: [.init(id: "f1")]))
        XCTAssertEqual(store.load(), Fixture.tokens(), "reading a page never signs anyone out")
    }

    func testANewUsernameOutlivesTheNextRenewal() async throws {
        let store = MemoryTokenStore(Fixture.tokens(endsIn: 10))
        let keeper = Fixture.keeper(transport(), store)
        await keeper.take(Fixture.tokens().user.with(username: "mira_v"))
        let renewed = try await keeper.current()
        XCTAssertEqual(renewed.refresh.value, "refresh-two")
        XCTAssertEqual(renewed.user.username, "mira_v", "the service still answers with the one from the sign-up")
        XCTAssertEqual(renewed.user.firstName, "Mira", "everything else is the service's")
        XCTAssertEqual(store.load(), renewed)
    }

    func testThePhotoOutlivesTheNextRenewalAndTheNextLaunch() async throws {
        let store = MemoryTokenStore(Fixture.tokens(endsIn: 10))
        let keeper = Fixture.keeper(transport(), store)
        await keeper.take(Fixture.tokens().user.with(avatarURL: photo))
        let renewed = try await keeper.current()
        XCTAssertEqual(renewed.refresh.value, "refresh-two")
        XCTAssertEqual(renewed.user.avatarURL, photo)
        let kept = try JSONDecoder().decode(AccountUser.self, from: JSONEncoder().encode(renewed.user))
        XCTAssertEqual(kept, renewed.user)
        let older = try JSONDecoder().decode(AccountUser.self, from: Data(
            #"{"id":"a","isEmailConfirmed":true,"providers":[],"factors":[]}"#.utf8
        ))
        XCTAssertEqual(older, AccountUser(id: "a"), "a session kept by a version without photos still opens")
    }

    func testARenewalUnderWayGoesOnAfterANewName() async throws {
        let transport = KeptRequestsTransport([
            route("POST", Fixture.refreshRoute, [.respond(200, json: Fixture.sessionJSON(), delayMs: 100)],
                  host: Fixture.service)
        ])
        let store = MemoryTokenStore(Fixture.tokens(endsIn: 10))
        let keeper = Fixture.keeper(transport, store)
        let waiting = Task { try await keeper.current() }
        while transport.requests.isEmpty { try await Task.sleep(nanoseconds: 5_000_000) }
        await keeper.take(Fixture.tokens().user.with(name: "Mira V"))
        let renewed = try await waiting.value
        XCTAssertEqual(renewed.refresh.value, "refresh-two")
        XCTAssertEqual(store.load()?.refresh.value, "refresh-two", "the one refresh token that still works is kept")
    }
}
#endif
