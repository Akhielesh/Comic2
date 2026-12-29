import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The ways in through another company's account (docs/ios/README.md § 2).
public enum SignInProvider: String, Sendable, Equatable {
    case apple, google
}

/// Which provider buttons the sheet shows. App Review 4.8: Google is offered only where Sign in with Apple is too, and
/// Apple only in a signed build whose server side is ready; otherwise email is the only way in. A personal copy never
/// goes through App Review and cannot have Sign in with Apple, so there Google stands beside email alone: an account
/// made with Google has no password to type.
public struct SignInOptions: Sendable, Equatable {
    public let apple: Bool
    public let google: Bool

    public static let emailOnly = SignInOptions(appleReady: false, googleReady: false,
                                                capabilities: AppCapabilities(isSigned: false, hasPrototype: false))

    public init(appleReady: Bool, googleReady: Bool, capabilities: AppCapabilities) {
        apple = capabilities.isAvailable(.signInWithApple, serverReady: appleReady)
        google = (apple || capabilities.isPersonal) && googleReady
    }

    /// Whether this build may have a provider to offer, before the server has said which.
    public static func mayHaveProvider(_ capabilities: AppCapabilities) -> Bool {
        capabilities.isAvailable(.signInWithApple, serverReady: true) || capabilities.isPersonal
    }

    public var hasProvider: Bool { apple || google }
}

/// A new person's answers in Finish your signup, by the web's rules. The date of birth is sent and never kept.
public struct SignupProfile: Sendable, Equatable {
    public static let usernameRule =
        "Use 3–20 letters, numbers or underscores. Capitalization does not change the username."
    public static let youngestAge = 8

    public var firstName: String
    public var lastName: String
    public var username: String
    public var birthday: Date?
    public var acceptsTerms: Bool

    public init(firstName: String = "", lastName: String = "", username: String = "", birthday: Date? = nil,
                acceptsTerms: Bool = false) {
        self.firstName = firstName
        self.lastName = lastName
        self.username = username
        self.birthday = birthday
        self.acceptsTerms = acceptsTerms
    }

    public var isUsernameValid: Bool {
        username.trimmingCharacters(in: .whitespacesAndNewlines)
            .range(of: #"^[A-Za-z0-9_]{3,20}$"#, options: .regularExpression) != nil
    }

    public var isComplete: Bool {
        AccountUser.filled(firstName) != nil && isUsernameValid && birthday != nil && acceptsTerms
    }

    /// The latest birthday the server takes, so the picker cannot offer a later one.
    public static func latestBirthday(now: Date, calendar: Calendar = .current) -> Date {
        calendar.date(byAdding: .year, value: -youngestAge, to: now) ?? now
    }

    /// The calendar day the person picked, whatever their time zone: "2014-05-09".
    static func day(_ date: Date, calendar: Calendar) -> String {
        var gregorian = Calendar(identifier: .gregorian)
        gregorian.timeZone = calendar.timeZone
        let parts = gregorian.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }
}

/// The two provider flows' server calls. All but the status are sent once: a grant, a nonce and a person check work a
/// single time.
public struct ProviderSignInAPI: Sendable {
    /// Proof that this app started the attempt: 32 random bytes in Base64URL, sent only with the grant they unlock.
    public typealias Secret = Redacted<String>

    public enum Answer: Sendable, Equatable {
        /// Ready to become a session (`AccountServiceClient.verify(tokenHash:)`).
        case signedIn(Redacted<String>)
        case needsProfile(NewPerson)
    }

    /// Somebody new: what the provider told, and the grant that finishes the sign-up.
    public struct NewPerson: Sendable, Equatable {
        public let provider: SignInProvider
        public let firstName: String
        public let lastName: String
        public let email: String
        /// Apple's private relay stands in for the person's address.
        public let hidesEmail: Bool
        public var grant: Redacted<String>
        public let secret: Secret

        public init(provider: SignInProvider, firstName: String, lastName: String = "", email: String,
                    hidesEmail: Bool = false, grant: Redacted<String>, secret: Secret) {
            self.provider = provider
            self.firstName = firstName
            self.lastName = lastName
            self.email = email
            self.hidesEmail = hidesEmail
            self.grant = grant
            self.secret = secret
        }
    }

    /// The server would not take a field; the same sign-up goes on with `grant`.
    public struct ProfileRefusal: Error, Sendable, Equatable {
        public let message: String
        public let isUsername: Bool
        public let grant: Redacted<String>
    }

    private let transport: any HTTPTransport
    private let sleep: QuietRetry.Sleep

    public init(transport: any HTTPTransport, sleep: @escaping QuietRetry.Sleep = QuietRetry.taskSleep) {
        self.transport = transport
        self.sleep = sleep
    }

    /// What the server is set up for. No answer means email alone.
    public func options(capabilities: AppCapabilities) async -> SignInOptions {
        // A build that can offer neither does not ask, nor does one ask about Apple that cannot offer it.
        guard SignInOptions.mayHaveProvider(capabilities) else { return .emailOnly }
        async let google = isNative("auth/google/status")
        let apple = capabilities.isAvailable(.signInWithApple, serverReady: true)
            ? await isNative("auth/apple/status") : false
        return await SignInOptions(appleReady: apple, googleReady: google, capabilities: capabilities)
    }

    /// Asked again quietly while the server wakes up, except when it says too many have asked: then not for now.
    private func isNative(_ path: String) async -> Bool {
        struct Status: Decodable { let native: Bool? }
        let status = try? await QuietRetry.run(policy: .safe, sleep: sleep, classify: { error in
            (error as? APIFailure)?.status == 429 ? .definite(status: 429, code: nil) : RequestOutcome.classify(error)
        }) {
            let (data, response) = try await transport.send(URLRequest(url: DreamStreamHosts.apiURL(path)))
            guard response.statusCode == 200 else { throw APIFailure(response: response, body: data) }
            return try JSONDecoder().decode(Status.self, from: data)
        }
        return status?.native ?? false
    }

    /// The address the system's sign-in sheet opens for Google.
    public func startGoogle(challenge: String, captchaToken: Redacted<String>) async throws -> URL {
        struct Body: Encodable {
            let appChallenge: String
            let captchaToken: Redacted<String>
        }
        struct Reply: Decodable { let authorizationUrl: String }
        let data = try await post("auth/google/native/start",
                                  Body(appChallenge: challenge, captchaToken: captchaToken))
        guard let reply = try? JSONDecoder().decode(Reply.self, from: data),
              let url = URL(string: reply.authorizationUrl), url.scheme == "https",
              url.host == "accounts.google.com" else { throw SignInProblem.unavailable }
        return url
    }

    public func finishGoogle(grant: Redacted<String>, secret: Secret) async throws -> Answer {
        try await complete("auth/google/native/complete", provider: .google, grant: grant, secret: secret, profile: nil)
    }

    /// The system's Apple answer; `nonce` is the secret whose SHA-256 the request carried.
    public func finishApple(identityToken: Redacted<String>, authorizationCode: Redacted<String>, nonce: Secret,
                            givenName: String?, familyName: String?) async throws -> Answer {
        struct Body: Encodable {
            let identityToken: Redacted<String>
            let authorizationCode: Redacted<String>
            let nonce: Secret
            let givenName: String?
            let familyName: String?
        }
        let data = try await post("auth/apple/native", Body(
            identityToken: identityToken, authorizationCode: authorizationCode, nonce: nonce,
            givenName: givenName, familyName: familyName
        ))
        return try answer(data, provider: .apple, grant: nil, secret: nonce)
    }

    /// Sends Finish your signup. Throws `ProfileRefusal` when a field has to change.
    public func finish(_ person: NewPerson, profile: SignupProfile,
                       calendar: Calendar = .current) async throws -> Answer {
        let path = person.provider == .apple ? "auth/apple/native/complete" : "auth/google/native/complete"
        return try await complete(path, provider: person.provider, grant: person.grant, secret: person.secret,
                                  profile: ProfileBody(profile, provider: person.provider, calendar: calendar))
    }

    private struct ProfileBody: Encodable {
        let username: String
        let firstName: String
        let lastName: String?
        let dob: String
        let acceptedTerms: Bool

        init(_ profile: SignupProfile, provider: SignInProvider, calendar: Calendar) {
            username = profile.username.trimmingCharacters(in: .whitespacesAndNewlines)
            firstName = profile.firstName.trimmingCharacters(in: .whitespacesAndNewlines)
            lastName = provider == .apple ? AccountUser.filled(profile.lastName) : nil
            dob = profile.birthday.map { SignupProfile.day($0, calendar: calendar) } ?? ""
            acceptedTerms = profile.acceptsTerms
        }
    }

    private func complete(_ path: String, provider: SignInProvider, grant: Redacted<String>, secret: Secret,
                          profile: ProfileBody?) async throws -> Answer {
        struct GoogleBody: Encodable {
            let grant: Redacted<String>
            let appSecret: Secret
            let profile: ProfileBody?
        }
        struct AppleBody: Encodable {
            let grant: Redacted<String>
            let nonce: Secret
            let profile: ProfileBody?
        }
        let data = provider == .google
            ? try await post(path, GoogleBody(grant: grant, appSecret: secret, profile: profile))
            : try await post(path, AppleBody(grant: grant, nonce: secret, profile: profile))
        return try answer(data, provider: provider, grant: grant, secret: secret)
    }

    private func answer(_ data: Data, provider: SignInProvider, grant: Redacted<String>?,
                        secret: Secret) throws -> Answer {
        struct Reply: Decodable {
            let tokenHash: Redacted<String>?
            let needsProfile: Bool?
            let firstName: String?
            let lastName: String?
            let email: String?
            let privateEmail: Bool?
            let grant: Redacted<String>?
        }
        guard let reply = try? JSONDecoder().decode(Reply.self, from: data) else { throw SignInProblem.unavailable }
        if let hash = reply.tokenHash { return .signedIn(hash) }
        guard reply.needsProfile == true, let grant = reply.grant ?? grant else { throw SignInProblem.unavailable }
        return .needsProfile(NewPerson(provider: provider, firstName: reply.firstName ?? "",
                                       lastName: reply.lastName ?? "", email: reply.email ?? "",
                                       hidesEmail: reply.privateEmail ?? false, grant: grant, secret: secret))
    }

    private func post(_ path: String, _ body: some Encodable) async throws -> Data {
        var request = URLRequest(url: DreamStreamHosts.apiURL(path))
        request.httpMethod = "POST"
        request.httpBody = try JSONEncoder().encode(body)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        let (data, response) = try await transport.send(request)
        if (200..<300).contains(response.statusCode) { return data }
        throw Self.refusal(APIFailure(response: response, body: data), body: data)
    }

    /// docs/ios/README.md § 2's answers, in the sheet's words.
    private static func refusal(_ failure: APIFailure, body: Data) -> Error {
        struct Fresh: Decodable { let grant: Redacted<String> }
        switch failure.status {
        case 422:
            guard let fresh = try? JSONDecoder().decode(Fresh.self, from: body) else { return SignInProblem.unavailable }
            let taken = failure.code == "username-taken"
            return ProfileRefusal(message: taken ? "That username is taken."
                                      : failure.message ?? "Check your details and try again.",
                                  isUsername: taken, grant: fresh.grant)
        case 409 where failure.code == "email-conflict": return SignInProblem.emailHasAccount
        case 410: return SignInProblem.tookTooLong
        case 429: return SignInProblem.tooManyTries
        case 400, 409: return failure.message.map(SignInProblem.told) ?? SignInProblem.unavailable
        default: return SignInProblem.unavailable
        }
    }
}

/// What came back to the app from Google's browser sheet.
public enum GoogleCallback: Sendable, Equatable {
    case grant(Redacted<String>)
    case failed

    public static let failedMessage = "Google sign-in was cancelled or expired. Try again or use email."

    /// `ai.dreamstreamstudio.comicstudio:/auth/google#google_finish=<grant>`; anything else is a failure.
    public init(_ url: URL) {
        self = .failed
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              parts.scheme?.lowercased() == DreamStreamHosts.appCallbackScheme,
              (parts.host ?? "").isEmpty, parts.path == "/auth/google",
              let fragment = parts.fragment, fragment.hasPrefix("google_finish=") else { return }
        let grant = String(fragment.dropFirst("google_finish=".count))
        guard grant.range(of: #"^[A-Za-z0-9_-]{43}$"#, options: .regularExpression) != nil else { return }
        self = .grant(Redacted(grant))
    }
}
