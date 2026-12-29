import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import ComicKit

/// Records the waits QuietRetry asks for, without waiting.
private final class SleepLog: @unchecked Sendable {
    private let lock = NSLock()
    private var values: [TimeInterval] = []

    var waits: [TimeInterval] {
        lock.lock(); defer { lock.unlock() }
        return values
    }

    var sleep: QuietRetry.Sleep {
        { [self] seconds in record(seconds) }
    }

    private func record(_ seconds: TimeInterval) {
        lock.lock(); defer { lock.unlock() }
        values.append(seconds)
    }
}

private struct Opaque: Error {}

final class QuietRetryTests: XCTestCase {
    /// Every failure that would be retried for a safe request.
    private let transientFailures: [Error] = [
        URLError(.timedOut), URLError(.networkConnectionLost), URLError(.notConnectedToInternet),
        URLError(.cannotConnectToHost), URLError(.cannotFindHost), URLError(.dnsLookupFailed),
        APIFailure(status: 408), APIFailure(status: 429, retryAfter: 3), APIFailure(status: 502),
        APIFailure(status: 503, retryAfter: 5), APIFailure(status: 504), AccountServiceFailure(status: 503, code: nil)
    ]

    func testTheScheduleIsOneTwoFourEightFifteenSecondsThenGivesUp() async {
        let log = SleepLog()
        var attempts = 0
        do {
            _ = try await QuietRetry.run(policy: .safe, sleep: log.sleep) { () -> Int in
                attempts += 1
                throw URLError(.timedOut)
            }
            XCTFail("The last transient failure must be rethrown.")
        } catch {
            XCTAssertEqual((error as? URLError)?.code, .timedOut)
        }
        XCTAssertEqual(attempts, 6)
        XCTAssertEqual(log.waits, [1, 2, 4, 8, 15])
    }

    func testAOnceRequestIsNeverRetriedWhateverTheFailure() async {
        for failure in transientFailures {
            let log = SleepLog()
            var attempts = 0
            do {
                _ = try await QuietRetry.run(policy: .once, sleep: log.sleep) { () -> Int in
                    attempts += 1
                    throw failure
                }
                XCTFail("\(failure) must be rethrown.")
            } catch {
                XCTAssertEqual(String(describing: error), String(describing: failure))
            }
            XCTAssertEqual(attempts, 1, "\(failure) was retried for a .once request")
            XCTAssertEqual(log.waits, [])
        }
    }

    func testSafeAndIdempotentRequestsRetryEveryTransientFailure() async throws {
        for policy in [RequestPolicy.safe, .idempotent] {
            for failure in transientFailures {
                let log = SleepLog()
                var attempts = 0
                let value = try await QuietRetry.run(policy: policy, sleep: log.sleep) { () -> String in
                    attempts += 1
                    if attempts == 1 { throw failure }
                    return "done"
                }
                XCTAssertEqual(value, "done")
                XCTAssertEqual(attempts, 2, "\(policy) \(failure)")
                XCTAssertEqual(log.waits.count, 1)
            }
        }
    }

    func testRetryAfterLongerThanTheScheduleIsHonouredUpToFifteenSeconds() async throws {
        let log = SleepLog()
        let answers: [Error] = [APIFailure(status: 503, retryAfter: 5), APIFailure(status: 429, retryAfter: 60),
                                APIFailure(status: 503, retryAfter: 0), APIFailure(status: 503, retryAfter: 3)]
        var attempts = 0
        let value = try await QuietRetry.run(policy: .safe, sleep: log.sleep) { () -> Int in
            defer { attempts += 1 }
            if attempts < answers.count { throw answers[attempts] }
            return attempts
        }
        XCTAssertEqual(value, 4)
        // 5 > 1; 60 capped at 15; 0 keeps the scheduled 4; 3 < 8 keeps 8.
        XCTAssertEqual(log.waits, [5, 15, 4, 8])
    }

    func testDefiniteFailuresAreNotRetried() async {
        let definite: [Error] = [APIFailure(status: 400, code: "BAD_REQUEST"), APIFailure(status: 401),
                                 APIFailure(status: 404, code: "NOT_FOUND"), APIFailure(status: 410),
                                 APIFailure(status: 500), URLError(.badServerResponse), URLError(.secureConnectionFailed),
                                 Opaque()]
        for failure in definite {
            let log = SleepLog()
            var attempts = 0
            do {
                _ = try await QuietRetry.run(policy: .safe, sleep: log.sleep) { () -> Int in
                    attempts += 1
                    throw failure
                }
                XCTFail("\(failure) must be rethrown.")
            } catch {
                XCTAssertFalse(error is CancellationError)
            }
            XCTAssertEqual(attempts, 1, "\(failure) was retried")
            XCTAssertEqual(log.waits, [])
        }
    }

    func testACancelEndsQuietlyWithCancellationError() async {
        let cancels: [(Error, RequestPolicy)] = [(CancellationError(), .safe), (CancellationError(), .idempotent),
                                                 (CancellationError(), .once), (URLError(.cancelled), .once)]
        for (failure, policy) in cancels {
            var attempts = 0
            do {
                _ = try await QuietRetry.run(policy: policy, sleep: SleepLog().sleep) { () -> Int in
                    attempts += 1
                    throw failure
                }
                XCTFail("A cancel must end the run.")
            } catch {
                XCTAssertTrue(error is CancellationError, "\(failure) under \(policy) gave \(error)")
            }
            XCTAssertEqual(attempts, 1)
        }
    }

    func testARequestTheSystemCancelledIsAskedAgain() async throws {
        let log = SleepLog()
        var attempts = 0
        let value = try await QuietRetry.run(policy: .safe, sleep: log.sleep) { () -> String in
            attempts += 1
            if attempts < 3 { throw URLError(.cancelled) }
            return "done"
        }
        XCTAssertEqual(value, "done")
        XCTAssertEqual(log.waits, [1, 2], "Nobody here cancelled it.")

        let given = Task { () -> Int in
            try await QuietRetry.run(policy: .safe, sleep: log.sleep) { () -> Int in
                // As a request reports it when its own task is cancelled.
                withUnsafeCurrentTask { $0?.cancel() }
                throw URLError(.cancelled)
            }
        }
        let error = await thrown { try await given.value }
        XCTAssertTrue(error is CancellationError)
        XCTAssertEqual(log.waits, [1, 2], "One that was given up is not.")
    }

    func testCancellingDuringAWaitStopsWithoutAnotherAttempt() async {
        var attempts = 0
        do {
            _ = try await QuietRetry.run(policy: .safe, sleep: { _ in throw CancellationError() }) { () -> Int in
                attempts += 1
                throw URLError(.networkConnectionLost)
            }
            XCTFail("The cancelled wait must end the run.")
        } catch {
            XCTAssertTrue(error is CancellationError)
        }
        XCTAssertEqual(attempts, 1)
    }

    func testACancelledTaskNeverStartsTheRequest() async {
        let task = Task { () -> Int in
            withUnsafeCurrentTask { $0?.cancel() }
            return try await QuietRetry.run(policy: .safe, sleep: SleepLog().sleep) { () -> Int in 1 }
        }
        do {
            _ = try await task.value
            XCTFail("A cancelled task must not run the request.")
        } catch {
            XCTAssertTrue(error is CancellationError)
        }
    }

    func testTheRealWaitEndsWhenItsTaskIsCancelled() async {
        let task = Task { try await QuietRetry.taskSleep(30) }
        task.cancel()
        do {
            try await task.value
            XCTFail("Cancelling must end the wait.")
        } catch {
            XCTAssertTrue(error is CancellationError)
        }
    }

    func testDelaysAndProgressGrace() {
        XCTAssertEqual((0..<5).compactMap { QuietRetry.delay(beforeRetry: $0, retryAfter: nil) }, [1, 2, 4, 8, 15])
        XCTAssertNil(QuietRetry.delay(beforeRetry: 5, retryAfter: nil))
        XCTAssertNil(QuietRetry.delay(beforeRetry: -1, retryAfter: nil))
        XCTAssertEqual(QuietRetry.delay(beforeRetry: 0, retryAfter: 2), 2)
        XCTAssertEqual(QuietRetry.delay(beforeRetry: 0, retryAfter: 900), 15)
        XCTAssertEqual(QuietRetry.delay(beforeRetry: 4, retryAfter: 1), 15)
        XCTAssertEqual(QuietRetry.delay(beforeRetry: 2, retryAfter: -3), 4)
        XCTAssertFalse(QuietRetry.showsProgress(after: 0))
        XCTAssertFalse(QuietRetry.showsProgress(after: 1.99))
        XCTAssertTrue(QuietRetry.showsProgress(after: 2))
        XCTAssertEqual(QuietRetry.progressGrace, 2)
    }

    func testOnlyGetAndHeadAreSafeWithoutAMark() {
        XCTAssertEqual(RequestPolicy.forMethod("GET"), .safe)
        XCTAssertEqual(RequestPolicy.forMethod("head"), .safe)
        XCTAssertEqual(RequestPolicy.forMethod(nil), .safe)
        for method in ["POST", "PUT", "PATCH", "DELETE", "post"] {
            XCTAssertEqual(RequestPolicy.forMethod(method), .once, method)
        }
        XCTAssertTrue(RequestPolicy.safe.retriesQuietly)
        XCTAssertTrue(RequestPolicy.idempotent.retriesQuietly)
        XCTAssertFalse(RequestPolicy.once.retriesQuietly)
    }

    func testClassification() {
        XCTAssertEqual(RequestOutcome.classify(CancellationError()), .cancelled)
        XCTAssertEqual(RequestOutcome.classify(URLError(.cancelled)), .cancelled)
        for code in [URLError.Code.timedOut, .networkConnectionLost, .notConnectedToInternet, .cannotConnectToHost] {
            XCTAssertEqual(RequestOutcome.classify(URLError(code)), .transient(retryAfter: nil), "\(code)")
        }
        XCTAssertEqual(RequestOutcome.classify(URLError(.badServerResponse)), .definite(status: nil, code: nil))
        XCTAssertEqual(RequestOutcome.classify(Opaque()), .definite(status: nil, code: nil))
        for status in [408, 429, 502, 503, 504] {
            XCTAssertEqual(RequestOutcome.classify(APIFailure(status: status, retryAfter: 7)), .transient(retryAfter: 7))
        }
        for status in [400, 401, 403, 404, 409, 410, 422, 500, 501] {
            XCTAssertEqual(RequestOutcome.classify(APIFailure(status: status, code: "X")), .definite(status: status, code: "X"))
        }
        XCTAssertEqual(RequestOutcome.classify(AccountServiceFailure(status: 400, code: "invalid_credentials")),
                       .definite(status: 400, code: "invalid_credentials"))
    }
}
