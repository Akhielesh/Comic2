import Foundation

/// What a web view does when a page does not load or its process ends (EXPERIENCE.md § 4.5, § 6.1): a waking server, a
/// dropped connection and a load nobody answers are tried again quietly for about a minute, the first ended process
/// reloads without a word, and only a true failure shows the calm line.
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
    /// How long a load may go without its page beginning to arrive.
    public static let loadLimit: TimeInterval = 20
    /// How long after the person asked a quiet try may still begin.
    public static let patience: TimeInterval = 60

    private var retries = 0
    private var lastEnd: Date?
    /// When the person asked for the page that is on its way.
    private var askedAt: Date?

    public init() {}

    public mutating func loadFailed(_ problem: Problem, at now: Date) -> Step {
        switch problem {
        case .offline:
            return .show(.offline)
        case .lasting:
            return .show(.unavailable)
        case .passing:
            let asked = askedAt ?? now
            askedAt = asked
            guard let wait = QuietRetry.delay(beforeRetry: retries, retryAfter: nil),
                  now.timeIntervalSince(asked) + wait < Self.patience else { return .show(.unavailable) }
            retries += 1
            return .loadAgain(after: wait)
        }
    }

    /// Nothing of the page has come within `loadLimit`: as good as a connection that dropped.
    public mutating func loadTookTooLong(at now: Date) -> Step {
        loadFailed(.passing, at: now)
    }

    public mutating func processEnded(at now: Date) -> Step {
        defer { lastEnd = now }
        if askedAt == nil { askedAt = now }
        if let lastEnd, now.timeIntervalSince(lastEnd) >= 0, now.timeIntervalSince(lastEnd) < Self.secondEndWindow {
            return .show(.unavailable)
        }
        return .loadAgain(after: 0)
    }

    /// The page is there to use: what goes wrong later has a minute of its own.
    public mutating func pageShown() {
        askedAt = nil
    }

    /// A page loaded: the next problem starts from the first quiet try again.
    public mutating func pageLoaded() {
        retries = 0
        askedAt = nil
    }

    /// The person asked for a page, tapped Try again, or the connection came back.
    public mutating func startOver(at now: Date) {
        lastEnd = nil
        cameBack(at: now)
    }

    /// The person looks again at a page that is still on its way.
    public mutating func cameBack(at now: Date) {
        retries = 0
        askedAt = now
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
