import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The account service's REST calls that the app needs, with the public client key: the same ones the web makes through
/// its library. Each request is sent once; who retries, and when, is the caller's decision. No request is made with an
/// Origin header, and no answer is logged.
public struct AccountServiceClient: Sendable {
    private let transport: any HTTPTransport
    private let origin: URL
    private let key: String
    private let now: @Sendable () -> Date

    public init(transport: any HTTPTransport, origin: URL = ComicCatalogAPI.origin,
                key: String = ComicCatalogAPI.anonymousKey, now: @escaping @Sendable () -> Date = { Date() }) {
        self.transport = transport
        self.origin = origin
        self.key = key
        self.now = now
    }

    // MARK: Ways in

    /// The address is sent as the web sends it: trimmed, in lower case.
    public func signIn(email: String, password: Redacted<String>,
                       captchaToken: Redacted<String>) async throws -> AccountTokens {
        struct Body: Encodable {
            struct Security: Encodable { let captcha_token: Redacted<String> }
            let email: String
            let password: Redacted<String>
            let gotrue_meta_security: Security
        }
        let body = Body(email: SignInForm.cleanedEmail(email), password: password,
                        gotrue_meta_security: .init(captcha_token: captchaToken))
        let tokens = try await session("token", query: "grant_type=password", body: body)
        guard tokens.user.isEmailConfirmed else {
            try? await signOut(access: tokens.access)
            throw SignInProblem.emailNotConfirmed
        }
        return tokens
    }

    /// Finishes a sign-in whose proof is a one-time hash the DreamStream server made (Google and Apple).
    public func verify(tokenHash: Redacted<String>) async throws -> AccountTokens {
        struct Body: Encodable {
            let token_hash: Redacted<String>
            let type = "magiclink"
        }
        return try await session("verify", body: Body(token_hash: tokenHash))
    }

    public func refresh(_ token: Redacted<String>) async throws -> AccountTokens {
        struct Body: Encodable { let refresh_token: Redacted<String> }
        return try await session("token", query: "grant_type=refresh_token", body: Body(refresh_token: token))
    }

    public func user(access: Redacted<String>) async throws -> AccountUser {
        let data = try await send(request("user", access: access))
        guard let wire = try? JSONDecoder().decode(UserWire.self, from: data) else { throw SignInProblem.unavailable }
        return wire.user
    }

    /// Ends this session only; the person's other devices stay signed in.
    public func signOut(access: Redacted<String>) async throws {
        var request = request("logout", query: "scope=local", access: access)
        request.httpMethod = "POST"
        _ = try await send(request)
    }

    // MARK: Two-step sign-in

    /// The account's verified authenticator apps, read fresh.
    public func factors(access: Redacted<String>) async throws -> [AccountUser.Factor] {
        try await user(access: access).factors
    }

    /// Starts a code check; the answer names it for `verify(code:)`.
    public func challenge(_ factor: AccountUser.Factor, access: Redacted<String>) async throws -> String {
        struct Answer: Decodable { let id: String }
        var request = request("factors/\(Self.segment(factor.id))/challenge", access: access)
        request.httpMethod = "POST"
        let data = try await send(request)
        guard let answer = try? JSONDecoder().decode(Answer.self, from: data) else { throw SignInProblem.unavailable }
        return answer.id
    }

    /// A right code answers with a new session that owes nothing.
    public func verify(code: String, factor: AccountUser.Factor, challenge: String,
                       access: Redacted<String>) async throws -> AccountTokens {
        struct Body: Encodable {
            let challenge_id: String
            let code: String
        }
        return try await session("factors/\(Self.segment(factor.id))/verify",
                                 body: Body(challenge_id: challenge, code: code), access: access)
    }

    /// Gives the two-step code for a session that owes it. An account can have several authenticator apps, a code fits
    /// only one of them, and the person cannot know which: each is asked in turn, from a fresh list, as on the web.
    public func stepUp(code: String, session: AccountTokens) async throws -> AccountTokens {
        let factors = try await factors(access: session.access)
        var refusal: Error = SignInProblem.wrongCode
        for factor in factors.prefix(10) {
            do {
                let challenge = try await challenge(factor, access: session.access)
                return try await verify(code: code, factor: factor, challenge: challenge, access: session.access)
            } catch let failure as AccountServiceFailure where failure.isAboutOneAuthenticator {
                refusal = failure
            }
        }
        // Two-step sign-in was turned off meanwhile: the renewed session owes nothing.
        if factors.isEmpty { return try await refresh(session.refresh) }
        throw refusal
    }

    /// Uses one of the recovery codes the person saved, by the same call as the web. A right one turns two-step sign-in
    /// off; the session is refreshed next.
    public func redeemRecoveryCode(_ code: String, access: Redacted<String>) async throws {
        struct Body: Encodable { let p_code: String }
        struct Answer: Decodable {
            let ok: Bool
            let error: String?
        }
        var request = restRequest("rpc/live_mfa_recover", access: access)
        request.httpMethod = "POST"
        request.httpBody = try JSONEncoder().encode(Body(p_code: code))
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let data = try await send(request)
        guard let answer = try? JSONDecoder().decode(Answer.self, from: data) else { throw SignInProblem.unavailable }
        guard !answer.ok else { return }
        switch answer.error {
        case "invalid_code": throw SignInProblem.wrongRecoveryCode
        case "too_many": throw SignInProblem.tooManyRecoveryCodes
        case "session_revoked", "signed_out": throw SignInProblem.sessionEnded
        // Nothing was changed, and the code still works.
        default: throw SignInProblem.unavailable
        }
    }

    // MARK: Requests

    /// A request to the data API as the signed-in person; row-level security decides what it returns.
    func restRequest(_ path: String, query: [URLQueryItem] = [], access: Redacted<String>) -> URLRequest {
        var parts = URLComponents(url: origin, resolvingAgainstBaseURL: false) ?? URLComponents()
        parts.path = "/rest/v1/" + path
        if !query.isEmpty { parts.queryItems = query }
        return signed(URLRequest(url: parts.url ?? origin), access: access)
    }

    /// A new picture in the public bucket, sent as the web's library sends it: never in the place of a file that is
    /// there, and for browsers to keep for a year, as its name is never used again.
    func uploadRequest(_ path: String, jpeg: Data, access: Redacted<String>) -> URLRequest {
        var parts = URLComponents(url: origin, resolvingAgainstBaseURL: false) ?? URLComponents()
        parts.path = "/storage/v1/object/" + AvatarAddress.bucket + "/" + path
        var request = signed(URLRequest(url: parts.url ?? origin), access: access)
        request.httpMethod = "POST"
        request.httpBody = jpeg
        request.setValue("image/jpeg", forHTTPHeaderField: "Content-Type")
        request.setValue("max-age=31536000", forHTTPHeaderField: "Cache-Control")
        request.setValue("false", forHTTPHeaderField: "x-upsert")
        return request
    }

    func request(_ path: String, query: String? = nil, access: Redacted<String>? = nil) -> URLRequest {
        var parts = URLComponents(url: origin, resolvingAgainstBaseURL: false) ?? URLComponents()
        parts.percentEncodedPath = "/auth/v1/" + path
        parts.percentEncodedQuery = query
        return signed(URLRequest(url: parts.url ?? origin), access: access)
    }

    private func signed(_ request: URLRequest, access: Redacted<String>?) -> URLRequest {
        var request = request
        request.setValue(key, forHTTPHeaderField: "apikey")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let access { request.setValue("Bearer \(access.value)", forHTTPHeaderField: "Authorization") }
        return request
    }

    private func session(_ path: String, query: String? = nil, body: some Encodable,
                         access: Redacted<String>? = nil) async throws -> AccountTokens {
        var request = request(path, query: query, access: access)
        request.httpMethod = "POST"
        request.httpBody = try JSONEncoder().encode(body)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let data = try await send(request)
        guard let wire = try? JSONDecoder().decode(SessionWire.self, from: data) else {
            throw SignInProblem.unavailable
        }
        return wire.tokens(now: now())
    }

    func send(_ request: URLRequest) async throws -> Data {
        let (data, response) = try await transport.send(request)
        guard (200..<300).contains(response.statusCode) else {
            throw AccountServiceFailure(status: response.statusCode, body: data)
        }
        return data
    }

    private static func segment(_ text: String) -> String {
        text.addingPercentEncoding(withAllowedCharacters: .alphanumerics.union(CharacterSet(charactersIn: "-_"))) ?? ""
    }
}

private struct SessionWire: Decodable {
    let access_token: String
    let refresh_token: String
    let expires_in: Double?
    let expires_at: Double?
    let user: UserWire

    func tokens(now: Date) -> AccountTokens {
        let access = Redacted(access_token)
        // `expires_in` counts from now, so a wrong device clock does not matter; the other two are the fallbacks.
        let end = expires_in.map { now.addingTimeInterval($0) }
            ?? expires_at.map { Date(timeIntervalSince1970: $0) }
            ?? AccessTokenClaims(access)?.expiresAt
            ?? now
        return AccountTokens(access: access, refresh: Redacted(refresh_token), expiresAt: end, user: user.user)
    }
}

/// The service's user. What a sign-up form or a provider wrote is read one field at a time, so an odd value costs that
/// field and never the sign-in.
private struct UserWire: Decodable {
    let user: AccountUser

    private enum Key: String, CodingKey {
        case id, email, email_confirmed_at, confirmed_at, user_metadata, app_metadata, factors
        case username, first_name, last_name, display_name, provider, providers
        case dreamstream_apple_sub, dreamstream_google_sub
    }

    private struct FactorWire: Decodable {
        let id: String
        let status: String?
        let factor_type: String?
    }

    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: Key.self)
        let person = try? values.nestedContainer(keyedBy: Key.self, forKey: .user_metadata)
        let account = try? values.nestedContainer(keyedBy: Key.self, forKey: .app_metadata)
        func text(_ key: Key) -> String? {
            AccountUser.filled(try? person?.decodeIfPresent(String.self, forKey: key))
        }
        let confirmed = (try? values.decodeIfPresent(String.self, forKey: .email_confirmed_at))
            ?? (try? values.decodeIfPresent(String.self, forKey: .confirmed_at))
        let providers = (try? account?.decodeIfPresent([String].self, forKey: .providers))
            ?? (try? account?.decodeIfPresent(String.self, forKey: .provider)).map { [$0] }
        // DreamStream's own Apple and Google sign-in ends in the hash of an email link, so the service calls such an
        // account "email". The mark the server leaves on it says which of the two it was made with.
        func isMade(with mark: Key) -> Bool {
            AccountUser.filled(try? account?.decodeIfPresent(String.self, forKey: mark)) != nil
        }
        let marks = [isMade(with: .dreamstream_apple_sub) ? "apple" : nil,
                     isMade(with: .dreamstream_google_sub) ? "google" : nil].compactMap { $0 }
        let factors = (try? values.decodeIfPresent([FactorWire].self, forKey: .factors)) ?? []
        user = AccountUser(
            id: try values.decode(String.self, forKey: .id),
            email: AccountUser.filled(try? values.decodeIfPresent(String.self, forKey: .email)),
            isEmailConfirmed: confirmed != nil,
            username: text(.username),
            firstName: text(.first_name),
            lastName: text(.last_name),
            displayName: text(.display_name),
            providers: marks + (providers ?? []).filter { !marks.contains($0) },
            factors: factors.filter { $0.status == "verified" && ($0.factor_type ?? "totp") == "totp" }
                .map { AccountUser.Factor(id: $0.id) }
        )
    }
}

/// The rules of the email step's fields.
public enum SignInForm {
    public static func cleanedEmail(_ text: String) -> String {
        text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    /// Whether the address could be one: something, an @, and a domain with a dot. The server decides the rest.
    public static func looksLikeEmail(_ text: String) -> Bool {
        let email = cleanedEmail(text)
        guard !email.contains(where: { $0.isWhitespace }) else { return false }
        let parts = email.split(separator: "@", omittingEmptySubsequences: false)
        guard parts.count == 2, !parts[0].isEmpty else { return false }
        let domain = parts[1].split(separator: ".", omittingEmptySubsequences: false)
        return domain.count >= 2 && domain.allSatisfy { !$0.isEmpty }
    }

    /// The digits of a typed or pasted code, at most six.
    public static func codeDigits(_ text: String) -> String {
        String(text.compactMap(\.wholeNumberValue).filter { (0...9).contains($0) }.map(String.init).joined().prefix(6))
    }

    /// Whether these are all the digits of a code from an authenticator app.
    public static func isWholeCode(_ code: String) -> Bool {
        code.count == 6 && codeDigits(code) == code
    }

    /// A recovery code has 12 letters and digits; spaces and dashes are how people copy it.
    public static func looksLikeRecoveryCode(_ text: String) -> Bool {
        text.unicodeScalars.filter { $0.isASCII && CharacterSet.alphanumerics.contains($0) }.count == 12
    }
}
