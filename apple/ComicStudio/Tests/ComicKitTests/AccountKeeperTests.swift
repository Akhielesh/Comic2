#if DEBUG
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import ComicKit

final class AccountKeeperTests: XCTestCase {
    private typealias Fixture = AccountFixture

    private func transport(_ steps: ScriptedTransport.Step...) -> KeptRequestsTransport {
        KeptRequestsTransport([
            .init(method: "POST", host: Fixture.service, path: Fixture.refreshRoute, steps: steps)
        ])
    }

    func testAFreshSessionIsUsedAsItIs() async throws {
        let transport = transport(.respond(500))
        let keeper = Fixture.keeper(transport, MemoryTokenStore(Fixture.tokens()))
        let tokens = try await keeper.current()
        XCTAssertEqual(tokens, Fixture.tokens())
        XCTAssertTrue(transport.requests.isEmpty)
    }

    func testALockedStoreIsReadOnceItOpens() async throws {
        let store = LockedTokenStore(Fixture.tokens())
        let keeper = Fixture.keeper(transport(.respond(500)), store)
        let before = await keeper.kept
        XCTAssertNil(before)
        store.unlock()
        let tokens = try await keeper.current()
        XCTAssertEqual(tokens, Fixture.tokens(), "locked is not signed out")
        XCTAssertEqual(store.inside.saves, 0, "nothing was removed or written meanwhile")
    }

    func testASignInCountsBeforeWhatALockedStoreHeld() async throws {
        let store = LockedTokenStore(Fixture.tokens())
        let keeper = Fixture.keeper(transport(.respond(500)), store)
        let newer = Fixture.tokens(endsIn: 7200)
        await keeper.adopt(newer)
        store.unlock()
        let kept = await keeper.kept
        XCTAssertEqual(kept, newer)
    }

    func testALockedStoreIsNotEmptiedByANewInstallsCheck() throws {
        let settings = try XCTUnwrap(UserDefaults(suiteName: "AccountKeeperTests.locked"))
        defer { settings.removePersistentDomain(forName: "AccountKeeperTests.locked") }
        let store = LockedTokenStore(Fixture.tokens())
        XCTAssertThrowsError(try InstalledTokenStore(store, settings: settings).load())
        XCTAssertEqual(store.inside.saves, 0)
    }

    /// An app started before the first unlock can go on finding its settings empty after it.
    func testSettingsThatStayEmptyAfterTheUnlockDoNotSignOut() throws {
        let settings = try XCTUnwrap(UserDefaults(suiteName: "AccountKeeperTests.unlocked"))
        defer { settings.removePersistentDomain(forName: "AccountKeeperTests.unlocked") }
        let store = LockedTokenStore(Fixture.tokens())
        let kept = InstalledTokenStore(store, settings: settings)
        let keepers = kept
        XCTAssertThrowsError(try kept.load())
        store.unlock()
        XCTAssertEqual(try kept.load(), Fixture.tokens())
        XCTAssertEqual(try keepers.load(), Fixture.tokens(), "the account and its keeper hold copies of one store")
        XCTAssertEqual(store.inside.saves, 0)
    }

    func testEveryoneWaitsForOneEarlyRenewal() async throws {
        let transport = transport(.respond(200, json: Fixture.sessionJSON(), delayMs: 80))
        let store = MemoryTokenStore(Fixture.tokens(endsIn: 240))
        let keeper = Fixture.keeper(transport, store)
        let names = try await withThrowingTaskGroup(of: String.self) { group in
            for _ in 0..<12 { group.addTask { try await keeper.current().refresh.value } }
            var all: [String] = []
            for try await name in group { all.append(name) }
            return all
        }
        XCTAssertEqual(names, Array(repeating: "refresh-two", count: 12))
        XCTAssertEqual(transport.requests.count, 1, "a refresh token works once")
        XCTAssertEqual(transport.requests.first?.sentJSON, ["refresh_token": "refresh-one"] as NSDictionary)
        XCTAssertEqual(store.load()?.refresh.value, "refresh-two")
        XCTAssertEqual(store.saves, 1)
    }

    func testAPassingFailureKeepsTheSession() async throws {
        let transport = transport(.fail(.networkConnectionLost), .respond(503), .respond(429),
                                  .respond(200, json: Fixture.sessionJSON()))
        let store = MemoryTokenStore(Fixture.tokens(endsIn: 240))
        let keeper = Fixture.keeper(transport, store)
        for _ in 0..<3 {
            let tokens = try await keeper.current()
            XCTAssertEqual(tokens.refresh.value, "refresh-one", "it still works for four minutes")
        }
        let tokens = try await keeper.current()
        XCTAssertEqual(tokens.refresh.value, "refresh-two")
    }

    func testAnEndedTokenIsNotSentWhenItCannotBeRenewed() async {
        let store = MemoryTokenStore(Fixture.tokens(endsIn: -5))
        let keeper = Fixture.keeper(transport(.fail(.notConnectedToInternet)), store)
        let error = await thrown { try await keeper.current() }
        XCTAssertEqual((error as? URLError)?.code, .notConnectedToInternet)
        XCTAssertNotNil(store.load(), "being offline never signs anyone out")
    }

    func testASessionLeftByAnotherInstallIsRemoved() throws {
        let suite = "account-keeper-tests-\(UUID().uuidString)"
        let settings = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { settings.removePersistentDomain(forName: suite) }
        let keychain = MemoryTokenStore(Fixture.tokens())
        let store = InstalledTokenStore(keychain, settings: settings)
        XCTAssertNil(try store.load())
        XCTAssertNil(keychain.load(), "what the deleted app left is gone")
        store.save(Fixture.tokens())
        XCTAssertEqual(try InstalledTokenStore(keychain, settings: settings).load()?.refresh.value, "refresh-one")
        store.save(nil)
        XCTAssertNil(keychain.load())
    }

    func testARefusalOfTheAppsOwnKeyKeepsTheSession() async throws {
        let store = MemoryTokenStore(Fixture.tokens(endsIn: 240))
        let keeper = Fixture.keeper(transport(.respond(401, json: #"{"message":"Invalid API key"}"#)), store)
        let tokens = try await keeper.current()
        XCTAssertEqual(tokens.refresh.value, "refresh-one")
        XCTAssertNotNil(store.load(), "it says nothing about the person's session")
    }

    func testARefusedRefreshTokenEndsTheSession() async {
        let refusal = #"{"code":400,"error_code":"refresh_token_not_found","msg":"Invalid Refresh Token"}"#
        let store = MemoryTokenStore(Fixture.tokens(endsIn: 10))
        let keeper = Fixture.keeper(transport(.respond(400, json: refusal)), store)
        for _ in 0..<2 {
            let error = await thrown { try await keeper.current() }
            XCTAssertEqual(error as? AccountKeeper.Ending, .signedOut)
        }
        XCTAssertNil(store.load())
    }

    func testSigningOutDuringARenewalStaysSignedOut() async throws {
        let transport = transport(.respond(200, json: Fixture.sessionJSON(), delayMs: 150))
        let store = MemoryTokenStore(Fixture.tokens(endsIn: 10))
        let keeper = Fixture.keeper(transport, store)
        let waiting = Task { try await keeper.current() }
        while transport.requests.isEmpty { try await Task.sleep(nanoseconds: 5_000_000) }
        let last = await keeper.forget()
        XCTAssertEqual(last?.refresh.value, "refresh-one")
        let error = await thrown { try await waiting.value }
        XCTAssertEqual(error as? AccountKeeper.Ending, .signedOut)
        XCTAssertNil(store.load())
        let kept = await keeper.kept
        XCTAssertNil(kept)
    }

    func testACancelledCallerDoesNotLoseTheNewToken() async throws {
        let transport = transport(.respond(200, json: Fixture.sessionJSON(), delayMs: 100))
        let store = MemoryTokenStore(Fixture.tokens(endsIn: 10))
        let keeper = Fixture.keeper(transport, store)
        let gone = Task { try await keeper.current() }
        while transport.requests.isEmpty { try await Task.sleep(nanoseconds: 5_000_000) }
        gone.cancel()
        let tokens = try await keeper.current()
        XCTAssertEqual(tokens.refresh.value, "refresh-two")
        XCTAssertEqual(transport.requests.count, 1)
    }

    func testARefusedRequestRenewsOnlyIfNobodyElseHas() async throws {
        let transport = transport(.respond(200, json: Fixture.sessionJSON()))
        let old = Fixture.tokens()
        let keeper = Fixture.keeper(transport, MemoryTokenStore(old))
        let first = try await keeper.renew(after: old.access)
        let second = try await keeper.renew(after: old.access)
        XCTAssertEqual(first, second)
        XCTAssertEqual(transport.requests.count, 1)
    }
}
#endif
