import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The web's rules for a new password, checked before anything is sent.
public enum PasswordRules {
    public enum Field: Sendable, Hashable {
        case password, confirmation
    }

    public static let shortest = 8

    /// What has to be put right, in the web's words and order, and the field it is about.
    public static func problem(password: String, confirmation: String) -> (field: Field, message: String)? {
        // The web counts UTF-16 units, so an emoji is two there and here.
        if password.utf16.count < shortest { return (.password, "Password must be at least 8 characters.") }
        let hasLetter = password.range(of: "[A-Za-z]", options: .regularExpression) != nil
        let hasDigit = password.range(of: "[0-9]", options: .regularExpression) != nil
        if !hasLetter || !hasDigit { return (.password, "Password must include letters and numbers.") }
        if password != confirmation { return (.confirmation, "Passwords do not match.") }
        return nil
    }
}

/// Why the account service did not take a new password, in words for the person. Its own wording is never shown.
public enum PasswordProblem: Error, Sendable, Equatable {
    case tooWeak
    case sameAsNow
    case notAllowed
    /// The service wants a sign-in from a short while ago first.
    case needsFreshSignIn
    /// The account has two-step sign-in and this session has not given its code.
    case needsCode
    case tooManyTries
    case offline
    /// The answer never came, so nobody knows whether the password changed.
    case unsure
    case unavailable

    public var message: String {
        switch self {
        case .tooWeak: return "That password is too easy to guess. Choose a longer or less common one."
        case .sameAsNow: return "That’s already your password. Choose a new one."
        case .notAllowed: return "That password can’t be used. Choose a different one."
        case .needsFreshSignIn:
            return "For your safety, sign out, sign in again, then change your password here."
        case .needsCode:
            return "Your two-step code is needed first. Sign out, sign in with your code, then change your password here."
        case .tooManyTries: return "Too many tries. Wait a minute, then try again."
        case .offline: return "You’re offline. Your password wasn’t changed."
        case .unsure:
            return "The connection dropped, so your password may have changed already. Try again to make sure."
        case .unavailable: return "Couldn’t change your password right now. Try again in a moment."
        }
    }

    /// Nil for a cancel: nothing is said about it.
    public static func from(_ error: Error) -> PasswordProblem? {
        if let failure = error as? AccountServiceFailure { return from(failure) }
        switch SignInProblem.from(error) {
        case nil: return nil
        case .offline: return .offline
        case .dropped: return .unsure
        default: return .unavailable
        }
    }

    private static func from(_ failure: AccountServiceFailure) -> PasswordProblem {
        switch failure.code {
        case "weak_password": return .tooWeak
        case "same_password": return .sameAsNow
        case "validation_failed": return .notAllowed
        case "reauthentication_needed", "reauth_nonce_missing", "reauthentication_not_valid": return .needsFreshSignIn
        case "insufficient_aal": return .needsCode
        default: break
        }
        switch failure.status {
        case 429: return .tooManyTries
        // A gateway gave up waiting. The service behind it may have gone on.
        case 408, 502, 504: return .unsure
        default: return .unavailable
        }
    }

    /// Whether other words in the field put it right.
    public var isAboutTheWords: Bool {
        switch self {
        case .tooWeak, .sameAsNow, .notAllowed: return true
        default: return false
        }
    }

    /// The same password sent again after an answer that never came: "it is your password already" means it changed.
    public func isDone(afterUnsure: Bool) -> Bool {
        afterUnsure && self == .sameAsNow
    }

    /// Whether the password may have changed all the same. A doubt from the try before ends only with an answer about
    /// the words: any other refusal says nothing about what happened then.
    public func leavesDoubt(afterUnsure: Bool) -> Bool {
        self == .unsure || (afterUnsure && !isAboutTheWords)
    }

    /// What to say for it. While there is a doubt nothing may say that the password did not change.
    public func said(afterUnsure: Bool) -> PasswordProblem {
        afterUnsure && (self == .offline || self == .unavailable) ? .unsure : self
    }
}

extension AccountTokens {
    /// This session, if it is the one of `person`, who asked. By the time something is sent somebody else may have signed
    /// in, and what the first person typed must never reach the other one's account.
    func of(_ person: String) throws -> AccountTokens {
        guard user.id == person else { throw AccountKeeper.Ending.signedOut }
        return self
    }
}

extension AccountServiceFailure {
    /// Whether the refusal was about the access token, so nothing was done and a renewed one may be taken. A refusal
    /// that names another reason is the answer, whatever its status.
    var isAboutTheToken: Bool {
        endsSession || (status == 401 && code == nil)
    }
}

extension AccountServiceClient {
    public func changePassword(_ password: Redacted<String>, access: Redacted<String>) async throws {
        struct Body: Encodable { let password: Redacted<String> }
        var request = request("user", access: access)
        request.httpMethod = "PUT"
        request.httpBody = try JSONEncoder().encode(Body(password: password))
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        _ = try await send(request)
    }

    /// Ends every session of the account but this one.
    public func signOutOthers(access: Redacted<String>) async throws {
        var request = request("logout", query: "scope=others", access: access)
        request.httpMethod = "POST"
        _ = try await send(request)
    }
}

extension SignedInAPI {
    /// Asks the account service as the signed-in person. `send` renews on every 401 and does not keep the service's
    /// reasons; a password must not travel twice for nothing, and the reasons are what the person is told. With `person`
    /// it is asked only in their session.
    func asked<Answer: Sendable>(
        by person: String? = nil,
        _ ask: @Sendable (Redacted<String>) async throws -> Answer
    ) async throws -> Answer {
        func checked(_ tokens: AccountTokens) throws -> AccountTokens {
            guard !tokens.owesCode else { throw AccountKeeper.Ending.signedOut }
            guard let person else { return tokens }
            return try tokens.of(person)
        }
        let tokens = try checked(await keeper.current())
        do {
            return try await ask(tokens.access)
        } catch let failure as AccountServiceFailure where failure.isAboutTheToken {
            return try await ask(checked(await keeper.renew(after: tokens.access)).access)
        }
    }

    /// Sent once, and only in the session of `person`, who typed it. Throws `PasswordProblem`, `AccountKeeper.Ending`
    /// when that session is over, or a cancel.
    public func changePassword(_ password: Redacted<String>, for person: String) async throws {
        do {
            try await asked(by: person) { try await service.changePassword(password, access: $0) }
        } catch let ending as AccountKeeper.Ending {
            throw ending
        } catch {
            throw PasswordProblem.from(error) ?? CancellationError()
        }
    }

    public func signOutOthers(for person: String) async throws {
        try await asked(by: person) { try await service.signOutOthers(access: $0) }
    }

    /// The browsers and devices the web's Settings lists, by its rules.
    public func devices(now: Date = Date()) async throws -> [AccountDevice] {
        let rows: [AccountDevice.Row] = try await read { tokens in
            service.restRequest("user_devices", query: [
                URLQueryItem(name: "select", value: "*"),
                URLQueryItem(name: "order", value: "last_seen.desc")
            ], access: tokens.access)
        }
        return AccountDevice.active(rows, now: now)
    }
}

/// A browser or device that signed in to the account on the web. The app does not write itself into that list.
public struct AccountDevice: Sendable, Equatable, Identifiable {
    /// Not seen for longer than this, a device is not listed.
    static let activeFor: TimeInterval = 45 * 24 * 60 * 60

    /// The name and browser together, which are one line of the list however often they were written down.
    public let id: String
    /// "iPhone · Safari"
    public let name: String
    public let lastSeen: Date
    public let firstSeen: Date?

    struct Row: Decodable {
        let device_name: String?
        let user_agent: String?
        let last_seen: String?
        let created_at: String?
    }

    static func active(_ rows: [Row], now: Date) -> [AccountDevice] {
        var newest: [String: AccountDevice] = [:]
        for row in rows {
            guard let seen = row.last_seen.flatMap(ServerDate.read), now.timeIntervalSince(seen) <= activeFor else {
                continue
            }
            let name = AccountUser.filled(row.device_name) ?? "Browser"
            let id = name + "|" + (row.user_agent ?? "")
            if let kept = newest[id], kept.lastSeen >= seen { continue }
            newest[id] = AccountDevice(id: id, name: name, lastSeen: seen,
                                       firstSeen: row.created_at.flatMap(ServerDate.read))
        }
        return newest.values.sorted { ($0.lastSeen, $1.id) > ($1.lastSeen, $0.id) }
    }

    /// "Last seen 5 minutes ago", in the web's steps, with the words written out for VoiceOver.
    public func lastSeenWords(now: Date, timeZone: TimeZone = .current) -> String {
        let minutes = Int(max(0, now.timeIntervalSince(lastSeen)) / 60)
        if minutes < 2 { return "Last seen just now" }
        if minutes < 60 { return "Last seen \(minutes) minutes ago" }
        let hours = minutes / 60
        if hours < 24 { return "Last seen \(ComicStage.plural(hours, "hour")) ago" }
        return "Last seen \(Self.day(lastSeen, timeZone: timeZone))"
    }

    public func firstSeenWords(timeZone: TimeZone = .current) -> String? {
        firstSeen.map { "First seen \(Self.day($0, timeZone: timeZone))" }
    }

    private static func day(_ date: Date, timeZone: TimeZone) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US")
        formatter.timeZone = timeZone
        formatter.dateFormat = "MMM d, yyyy"
        return formatter.string(from: date)
    }
}
