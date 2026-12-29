import Foundation

/// The person a session belongs to, as the account service describes them: only what the app shows or decides with.
public struct AccountUser: Codable, Sendable, Equatable {
    /// An authenticator app set up on the account.
    public struct Factor: Codable, Sendable, Equatable {
        public let id: String

        public init(id: String) {
            self.id = id
        }
    }

    public let id: String
    public let email: String?
    public let isEmailConfirmed: Bool
    public let username: String?
    public let firstName: String?
    public let lastName: String?
    /// The one name the person chose for every DreamStream studio, when they set one.
    public let displayName: String?
    /// The photo in the public profile, only where `AvatarAddress` lets the app show one from. Kept with the session, so
    /// it is known at the next launch; the account service itself does not know it.
    public let avatarURL: URL?
    /// The ways in the account has, in the service's words ("email", "apple", "google").
    public let providers: [String]
    /// Verified authenticator apps. Any of them means a password alone does not finish a sign-in.
    public let factors: [Factor]

    public init(id: String, email: String? = nil, isEmailConfirmed: Bool = true, username: String? = nil,
                firstName: String? = nil, lastName: String? = nil, displayName: String? = nil, avatarURL: URL? = nil,
                providers: [String] = [], factors: [Factor] = []) {
        self.id = id
        self.email = email
        self.isEmailConfirmed = isEmailConfirmed
        self.username = username
        self.firstName = firstName
        self.lastName = lastName
        self.displayName = displayName
        self.avatarURL = avatarURL
        self.providers = providers
        self.factors = factors
    }

    /// The name to show: the chosen one, else first and last, else the username, else the part of the address before
    /// the @. Nil when there is none of them.
    public var shownName: String? {
        if let displayName = Self.filled(displayName) { return displayName }
        let joined = [firstName, lastName].compactMap(Self.filled).joined(separator: " ")
        if !joined.isEmpty { return joined }
        if let username = Self.filled(username) { return username }
        return Self.filled(email?.split(separator: "@", maxSplits: 1).first.map(String.init))
    }

    /// One or two capital letters for the avatar; nil when the name starts with neither a letter nor a digit.
    public var initials: String? {
        guard let name = shownName else { return nil }
        let words = name.split(whereSeparator: { $0.isWhitespace })
        let letters = [words.first, words.count > 1 ? words.last : nil]
            .compactMap { $0?.first(where: { $0.isLetter || $0.isNumber }) }
        return letters.isEmpty ? nil : String(letters).uppercased()
    }

    /// The way in by its name, for a row whose title already asks how; nil when it is not known.
    public var signInWay: String? {
        if providers.contains("apple") { return "Sign in with Apple" }
        if providers.contains("google") { return "Google" }
        if providers.contains("email") { return "Email" }
        return nil
    }

    /// The way in as a line of its own, for the Account sheet; nil when it is not known.
    public var signInMethod: String? {
        guard let way = signInWay else { return nil }
        return "Using " + (way == "Email" ? "email" : way)
    }

    static func filled(_ text: String?) -> String? {
        guard let text = text?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else { return nil }
        return text
    }
}

/// A signed-in session, kept only in the Keychain. Printing one shows no secret.
public struct AccountTokens: Codable, Sendable, Equatable {
    public let access: Redacted<String>
    /// Works once: each refresh answers with the next one.
    public let refresh: Redacted<String>
    public let expiresAt: Date
    public let user: AccountUser

    public init(access: Redacted<String>, refresh: Redacted<String>, expiresAt: Date, user: AccountUser) {
        self.access = access
        self.refresh = refresh
        self.expiresAt = expiresAt
        self.user = user
    }

    /// Whether the account has two-step sign-in and this session has not given its code yet. It decides which screen to
    /// show; the server makes its own decision about every request.
    public var owesCode: Bool {
        !user.factors.isEmpty && AccessTokenClaims(access)?.assuranceLevel != "aal2"
    }
}

/// What the app reads from an access token to decide what to show. The signature is not checked here, so nothing is
/// ever allowed because of these values.
public struct AccessTokenClaims: Sendable, Equatable {
    public let expiresAt: Date?
    /// "aal1" after one step, "aal2" after two.
    public let assuranceLevel: String?

    private struct Payload: Decodable {
        let exp: Double?
        let aal: String?
    }

    public init?(_ token: Redacted<String>) {
        let parts = token.value.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 3, let data = Base64URL.decode(String(parts[1])),
              let payload = try? JSONDecoder().decode(Payload.self, from: data) else { return nil }
        expiresAt = payload.exp.map { Date(timeIntervalSince1970: $0) }
        assuranceLevel = payload.aal
    }
}

/// Base64 with the URL alphabet and no padding.
public enum Base64URL {
    public static func encode(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    public static func decode(_ text: String) -> Data? {
        var base64 = text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while base64.count % 4 != 0 { base64 += "=" }
        return Data(base64Encoded: base64)
    }
}

/// When an access token is renewed: early, so a request never leaves with one about to end.
public enum TokenRenewal {
    /// Renew once less than this is left.
    public static let early: TimeInterval = 5 * 60
    /// A token with less than this left is not sent at all.
    public static let tooLate: TimeInterval = 15

    public static func isDue(_ expiresAt: Date, now: Date) -> Bool {
        expiresAt.timeIntervalSince(now) < early
    }

    /// Whether the token still works, when renewing it failed for a passing reason.
    public static func isUsable(_ expiresAt: Date, now: Date) -> Bool {
        expiresAt.timeIntervalSince(now) > tooLate
    }
}
