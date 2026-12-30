import Foundation

/// Why a sign-in step did not finish, with the words the sheet shows for it. The account service's own wording and its
/// codes are never shown; the DreamStream routes write theirs for people, so those are.
public enum SignInProblem: Error, Sendable, Equatable {
    case wrongPassword
    case emailNotConfirmed
    case wrongCode
    case codeExpired
    case wrongRecoveryCode
    case tooManyRecoveryCodes
    /// The person check was refused or had run out; the next try gets a fresh one.
    case checkFailed
    case tooManyTries
    /// The account cannot sign in at the moment (it was paused, or its email sign-in is off).
    case accountUnavailable
    /// The half-finished sign-in ran out.
    case tookTooLong
    case offline
    case dropped
    case unavailable
    /// The session is over; sign in again.
    case sessionEnded
    case emailHasAccount
    /// A DreamStream route's own words.
    case told(String)

    public var message: String {
        switch self {
        case .wrongPassword: return "That email and password don’t match."
        case .emailNotConfirmed: return "Confirm your email first. The link is in the message we sent you."
        case .wrongCode: return "That code didn’t work."
        case .codeExpired: return "That code ran out. Enter the newest one."
        case .wrongRecoveryCode:
            return "That recovery code didn’t work. Check it against the list you saved. Each code works once."
        case .tooManyRecoveryCodes:
            return "Too many tries. For your safety, wait 15 minutes before trying another recovery code."
        case .checkFailed: return "Couldn’t check. Try again."
        case .tooManyTries: return "Too many tries. Wait a minute, then try again."
        case .accountUnavailable: return "This account can’t sign in right now. Write to us from Account › Help."
        case .tookTooLong: return "That took too long. Let’s start again."
        case .offline: return "You’re offline. Connect to sign in."
        case .dropped: return "Couldn’t finish signing in. Try again."
        case .unavailable: return "Sign-in isn’t available right now. Try again in a moment."
        case .sessionEnded: return "You were signed out. Sign in to keep going."
        case .emailHasAccount: return "This email already has an account. Use your existing sign-in method."
        case .told(let words): return words
        }
    }

    /// Said calmly when the app was in the background and an attempt was cut short there.
    public static let interrupted = "Sign-in was interrupted. Try again."

    /// Whether `error` is how a request ends when the system stops it in the background: nothing the person did, and
    /// nothing the server answered.
    public static func isInterruption(_ error: Error) -> Bool {
        switch from(error) {
        case nil, .dropped?, .offline?: return true
        default: return false
        }
    }

    /// Any error of a sign-in request as a problem. A cancel is `nil`: nothing is said about it.
    public static func from(_ error: Error) -> SignInProblem? {
        if let problem = error as? SignInProblem { return problem }
        if let failure = error as? AccountServiceFailure { return failure.problem }
        if let failure = error as? APIFailure {
            return failure.status == 429 ? .tooManyTries : .unavailable
        }
        if let error = error as? URLError {
            switch error.code {
            case .cancelled: return nil
            case .notConnectedToInternet, .dataNotAllowed, .internationalRoamingOff: return .offline
            default: return .dropped
            }
        }
        if error is CancellationError { return nil }
        return .unavailable
    }
}

/// A refusal from the account service: `{code, error_code, msg}`, or `{error, error_description}` from older answers.
public struct AccountServiceFailure: Error, Sendable, Equatable, CustomStringConvertible {
    public let status: Int
    public let code: String?

    public init(status: Int, code: String?) {
        self.status = status
        self.code = code
    }

    init(status: Int, body: Data) {
        struct Wire: Decodable {
            let error_code: String?
            let error: String?
            let msg: String?
            let error_description: String?
        }
        let wire = try? JSONDecoder().decode(Wire.self, from: body)
        let words = (wire?.msg ?? wire?.error_description ?? "").lowercased()
        var code = wire?.error_code ?? wire?.error
        // Answers from before the service had codes are told apart by their words.
        if wire?.error_code == nil {
            if words.contains("invalid login credentials") { code = "invalid_credentials" }
            if words.contains("email not confirmed") { code = "email_not_confirmed" }
            if words.contains("captcha") { code = "captcha_failed" }
        }
        self.init(status: status, code: code)
    }

    public var description: String {
        "AccountServiceFailure(status: \(status), code: \(code ?? "none"))"
    }

    /// Whether the session itself is over, so asking again with it can never work. Anything unclear keeps the session.
    public var endsSession: Bool {
        guard (400..<500).contains(status), status != 408, status != 429 else { return false }
        switch code {
        case "refresh_token_not_found", "refresh_token_already_used", "session_not_found", "session_expired",
             "user_not_found", "user_banned", "invalid_grant", "bad_jwt", "no_authorization":
            return true
        default:
            // A 401 without a code is about the app's own key, not about the person's session.
            return false
        }
    }

    /// Whether the code did not fit this authenticator app, so another one on the account may still know it. Anything
    /// else would refuse the next one too.
    var isAboutOneAuthenticator: Bool {
        code == "mfa_verification_failed" || code == "mfa_challenge_expired"
    }

    var problem: SignInProblem {
        switch code {
        case "invalid_credentials", "invalid_grant": return .wrongPassword
        case "email_not_confirmed": return .emailNotConfirmed
        case "captcha_failed": return .checkFailed
        case "mfa_verification_failed", "mfa_verification_rejected": return .wrongCode
        case "mfa_challenge_expired": return .codeExpired
        case "user_banned", "email_provider_disabled": return .accountUnavailable
        case "otp_expired": return .tookTooLong
        case "refresh_token_not_found", "refresh_token_already_used", "session_not_found", "session_expired",
             "user_not_found", "bad_jwt", "no_authorization":
            return .sessionEnded
        default:
            return status == 429 ? .tooManyTries : .unavailable
        }
    }
}
