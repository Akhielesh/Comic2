import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Whether a request may be sent again without the person asking (D15).
public enum RequestPolicy: Sendable, Equatable {
    /// GET and HEAD: reading twice changes nothing.
    case safe
    /// A write the server treats as the same request when it arrives twice, marked explicitly at its call site
    /// (deletion status and cancel, caps, allowance, the My comics list).
    case idempotent
    /// Sent once and never again automatically: every sign-in exchange (Apple, Google, the password grant, verify, the
    /// two-step code, recovery), the hand-off, reports, feedback, likes and the deletion request. Their tokens, nonces
    /// and grants work once, so a retry would reuse a spent credential or duplicate the work.
    case once

    public var retriesQuietly: Bool { self != .once }

    /// The policy an HTTP method has without an explicit mark: only GET and HEAD are safe.
    public static func forMethod(_ method: String?) -> RequestPolicy {
        switch (method ?? "GET").uppercased() {
        case "GET", "HEAD": return .safe
        default: return .once
        }
    }
}

/// What a failed request means for the person (R18): a cancel is normal, a transient failure is retried quietly,
/// and only a definite answer is ever shown.
public enum RequestOutcome: Sendable, Equatable {
    /// Cancelled, often by leaving a screen or the app going to the background. Never an error.
    case cancelled
    /// The network or a waking backend: try again later. `retryAfter` is the server's `Retry-After`, in seconds.
    case transient(retryAfter: Int?)
    /// The server answered and it will answer the same again; `status` is nil for a failure that was not an HTTP
    /// answer (a malformed body, a refused certificate).
    case definite(status: Int?, code: String?)

    /// HTTP statuses that mean "try again": a timeout, a rate limit and the gateway answers of a waking container.
    public static let transientStatuses: Set<Int> = [408, 429, 502, 503, 504]

    static let transientNetworkCodes: Set<URLError.Code> = [
        .timedOut, .networkConnectionLost, .notConnectedToInternet, .cannotConnectToHost,
        .cannotFindHost, .dnsLookupFailed
    ]

    public static func classify(_ error: Error) -> RequestOutcome {
        if error is CancellationError { return .cancelled }
        if let failure = error as? APIFailure { return failure.outcome }
        // A read as the signed-in person may renew their session first, and that server can be busy too.
        if let failure = error as? AccountServiceFailure { return classify(status: failure.status, code: failure.code) }
        if let urlError = error as? URLError {
            if urlError.code == .cancelled { return .cancelled }
            if transientNetworkCodes.contains(urlError.code) { return .transient(retryAfter: nil) }
            return .definite(status: nil, code: nil)
        }
        return .definite(status: nil, code: nil)
    }

    public static func classify(status: Int, code: String? = nil, retryAfter: Int? = nil) -> RequestOutcome {
        transientStatuses.contains(status) ? .transient(retryAfter: retryAfter) : .definite(status: status, code: code)
    }
}
