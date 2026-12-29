import Foundation

/// R18 and D15: a waking backend, a dropped connection or a cancel is never shown as an error. Transient failures of
/// `.safe` and `.idempotent` requests are retried after 1, 2, 4, 8 and 15 seconds; a `.once` request is never retried.
/// Progress is shown only once `progressGrace` has passed.
public enum QuietRetry {
    /// The waits before the second to the sixth attempt.
    public static let delays: [TimeInterval] = [1, 2, 4, 8, 15]
    /// No wait is ever longer than this, whatever `Retry-After` asks for.
    public static let longestWait: TimeInterval = 15
    /// Show progress only after this long (R18: "progress after a 2-second grace period").
    public static let progressGrace: TimeInterval = 2

    public typealias Sleep = @Sendable (TimeInterval) async throws -> Void

    /// Waits with `Task.sleep`, so cancelling the task ends the wait with `CancellationError`.
    public static let taskSleep: Sleep = { seconds in
        try await Task.sleep(nanoseconds: UInt64(max(0, seconds) * 1_000_000_000))
    }

    /// Whether a screen that has waited `elapsed` seconds should show progress yet.
    public static func showsProgress(after elapsed: TimeInterval) -> Bool {
        elapsed >= progressGrace
    }

    /// The wait before retry number `retry` (0-based): the schedule's delay, or a longer `Retry-After`, never more
    /// than `longestWait`. Nil when the schedule is used up.
    public static func delay(beforeRetry retry: Int, retryAfter: Int?) -> TimeInterval? {
        guard retry >= 0, retry < delays.count else { return nil }
        let asked = retryAfter.map { TimeInterval(max(0, $0)) } ?? 0
        return min(longestWait, max(delays[retry], asked))
    }

    /// Runs `operation`, retrying transient failures when `policy` allows it.
    /// - A cancel (classified `.cancelled`, or the task cancelled while waiting) ends with `CancellationError`. When this
    ///   task still runs, nobody here cancelled the request: the system did, in the background, and it is retried like
    ///   a dropped one.
    /// - A definite failure, a `.once` request's failure, or the last transient failure is rethrown as it was.
    public static func run<Value>(
        policy: RequestPolicy,
        sleep: Sleep = taskSleep,
        classify: (Error) -> RequestOutcome = RequestOutcome.classify(_:),
        _ operation: () async throws -> Value
    ) async throws -> Value {
        var retry = 0
        while true {
            try Task.checkCancellation()
            do {
                return try await operation()
            } catch {
                let wait: TimeInterval
                switch classify(error) {
                case .cancelled:
                    guard error is URLError, !Task.isCancelled, policy.retriesQuietly,
                          let next = delay(beforeRetry: retry, retryAfter: nil) else { throw CancellationError() }
                    wait = next
                case .definite:
                    throw error
                case .transient(let retryAfter):
                    guard policy.retriesQuietly, let next = delay(beforeRetry: retry, retryAfter: retryAfter) else {
                        throw error
                    }
                    wait = next
                }
                try await sleep(wait)
                retry += 1
            }
        }
    }
}
