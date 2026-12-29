#if DEBUG
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
@testable import ComicKit

/// Answers from a scripted scenario and keeps what was sent, so a test can check a request's body and headers.
final class KeptRequestsTransport: HTTPTransport, @unchecked Sendable {
    private let script: ScriptedTransport
    private let lock = NSLock()
    private var kept: [URLRequest] = []

    init(_ routes: [ScriptedTransport.Route]) {
        do {
            script = try ScriptedTransport(routes: routes, sleep: QuietRetry.taskSleep)
        } catch {
            fatalError("The test's routes are not valid: \(error)")
        }
    }

    var requests: [URLRequest] {
        lock.lock(); defer { lock.unlock() }
        return kept
    }

    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        keep(request)
        return try await script.send(request)
    }

    private func keep(_ request: URLRequest) {
        lock.lock(); defer { lock.unlock() }
        kept.append(request)
    }
}

extension URLRequest {
    var sentJSON: NSDictionary? {
        httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? NSDictionary }
    }

    func queryValue(_ name: String) -> String? {
        url.flatMap { URLComponents(url: $0, resolvingAgainstBaseURL: false) }?
            .queryItems?.first { $0.name == name }?.value
    }
}

final class MemoryTokenStore: AccountTokenStore, @unchecked Sendable {
    private let lock = NSLock()
    private var tokens: AccountTokens?
    private var count = 0

    init(_ tokens: AccountTokens? = nil) {
        self.tokens = tokens
    }

    var saves: Int {
        lock.lock(); defer { lock.unlock() }
        return count
    }

    func load() -> AccountTokens? {
        lock.lock(); defer { lock.unlock() }
        return tokens
    }

    func save(_ tokens: AccountTokens?) {
        lock.lock(); defer { lock.unlock() }
        self.tokens = tokens
        count += 1
    }
}

/// What a device that has not been unlocked since it started holds.
final class LockedTokenStore: AccountTokenStore, @unchecked Sendable {
    let inside: MemoryTokenStore
    private let lock = NSLock()
    private var isLocked = true

    init(_ tokens: AccountTokens) {
        inside = MemoryTokenStore(tokens)
    }

    func unlock() {
        lock.lock(); defer { lock.unlock() }
        isLocked = false
    }

    func load() throws -> AccountTokens? {
        lock.lock(); defer { lock.unlock() }
        if isLocked { throw AccountStoreLocked() }
        return inside.load()
    }

    func save(_ tokens: AccountTokens?) {
        inside.save(tokens)
    }
}

/// Invented people and sessions.
enum AccountFixture {
    static let now = Date(timeIntervalSince1970: 1_800_000_000)
    static let userID = "11111111-2222-4333-8444-555555555555"
    static let comicID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"
    static let service = ComicCatalogAPI.origin.host!

    /// An unsigned token with only the claims the app reads.
    static func accessToken(aal: String = "aal1", name: String = "one") -> String {
        let payload = #"{"exp":1800003600,"aal":"\#(aal)","session":"\#(name)"}"#
        return ["{}", payload, "signature"].map { Base64URL.encode(Data($0.utf8)) }.joined(separator: ".")
    }

    static func tokens(name: String = "one", aal: String = "aal1", endsIn seconds: TimeInterval = 3600,
                       factors: [AccountUser.Factor] = []) -> AccountTokens {
        AccountTokens(access: Redacted(accessToken(aal: aal, name: name)), refresh: Redacted("refresh-\(name)"),
                      expiresAt: now.addingTimeInterval(seconds),
                      user: AccountUser(id: userID, email: "mira@example.com", factors: factors))
    }

    static func sessionJSON(name: String = "two", aal: String = "aal1", confirmed: Bool = true,
                            factors: String = "[]") -> String {
        """
        {"access_token":"\(accessToken(aal: aal, name: name))","refresh_token":"refresh-\(name)",
         "token_type":"bearer","expires_in":3600,"expires_at":1800003600,
         "user":{"id":"\(userID)","email":"mira@example.com",
           "email_confirmed_at":\(confirmed ? #""2026-12-01T10:00:00Z""# : "null"),
           "user_metadata":{"username":"mira_draws","first_name":"Mira","last_name":"Vale","age":7},
           "app_metadata":{"provider":"email","providers":["email"]},"factors":\(factors)}}
        """
    }

    static func client(_ transport: any HTTPTransport) -> AccountServiceClient {
        AccountServiceClient(transport: transport, now: { now })
    }

    static func keeper(_ transport: any HTTPTransport, _ store: any AccountTokenStore) -> AccountKeeper {
        AccountKeeper(client: client(transport), store: store, now: { now })
    }

    static func api(_ transport: any HTTPTransport, _ store: MemoryTokenStore) -> SignedInAPI {
        SignedInAPI(keeper: keeper(transport, store), transport: transport, service: client(transport),
                    sleep: { _ in })
    }

    static let refreshRoute = "/auth/v1/token"
}

/// The error an operation throws, for `XCTAssertEqual`.
func thrown<Value>(_ operation: () async throws -> Value) async -> Error? {
    do {
        _ = try await operation()
        return nil
    } catch {
        return error
    }
}
#endif
