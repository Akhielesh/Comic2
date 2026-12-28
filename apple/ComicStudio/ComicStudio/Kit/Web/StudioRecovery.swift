import Foundation

/// What a web view does when a page does not load or its process ends (EXPERIENCE.md § 4.5, § 6.1): a waking server and a
/// dropped connection are tried again quietly, the first ended process reloads without a word, and only a true failure
/// shows the calm line.
public struct StudioRecovery: Sendable, Equatable {
    public enum Problem: Sendable, Equatable {
        /// The device has no connection.
        case offline
        /// Worth another try: a waking server, a connection that dropped.
        case passing
        case lasting
    }

    public enum Failure: Sendable, Equatable {
        case offline
        case unavailable
    }

    public enum Step: Sendable, Equatable {
        case loadAgain(after: TimeInterval)
        case show(Failure)
    }

    /// A process that ends again this soon after a quiet reload will not be helped by another.
    static let secondEndWindow: TimeInterval = 30

    private var retries = 0
    private var lastEnd: Date?

    public init() {}

    public mutating func loadFailed(_ problem: Problem) -> Step {
        switch problem {
        case .offline:
            return .show(.offline)
        case .lasting:
            return .show(.unavailable)
        case .passing:
            guard let wait = QuietRetry.delay(beforeRetry: retries, retryAfter: nil) else { return .show(.unavailable) }
            retries += 1
            return .loadAgain(after: wait)
        }
    }

    public mutating func processEnded(at now: Date) -> Step {
        defer { lastEnd = now }
        if let lastEnd, now.timeIntervalSince(lastEnd) >= 0, now.timeIntervalSince(lastEnd) < Self.secondEndWindow {
            return .show(.unavailable)
        }
        return .loadAgain(after: 0)
    }

    /// A page loaded: the next problem starts from the first quiet try again.
    public mutating func pageLoaded() {
        retries = 0
    }

    /// The person tapped Try again, or the connection came back.
    public mutating func startOver() {
        retries = 0
        lastEnd = nil
    }

    /// An HTTP answer that is not a page, or nil for one that is.
    public static func problem(status: Int) -> Problem? {
        guard status >= 400 else { return nil }
        return RequestOutcome.transientStatuses.contains(status) ? .passing : .lasting
    }

    /// WebKit's or the network's error, or nil for one that is no failure: a load that was replaced, or one the
    /// navigation rules cancelled (WebKit's 102).
    public static func problem(domain: String, code: Int) -> Problem? {
        if domain == "WebKitErrorDomain" { return code == 102 ? nil : .lasting }
        guard domain == NSURLErrorDomain else { return .lasting }
        switch URLError.Code(rawValue: code) {
        case .cancelled: return nil
        case .notConnectedToInternet, .dataNotAllowed, .internationalRoamingOff, .callIsActive: return .offline
        case .timedOut, .networkConnectionLost, .cannotConnectToHost, .cannotFindHost, .dnsLookupFailed,
             .badServerResponse, .resourceUnavailable:
            return .passing
        default: return .lasting
        }
    }
}
