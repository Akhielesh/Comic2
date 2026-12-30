import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// An answer that is still arriving: its head, then its body piece by piece. The pieces end when the server ends the
/// answer and throw when the connection is cut. Letting go of them, or cancelling the task that reads them, closes the
/// connection.
public struct EventStream: Sendable {
    public let response: HTTPURLResponse
    public let pieces: AsyncThrowingStream<Data, Error>

    public init(response: HTTPURLResponse, pieces: AsyncThrowingStream<Data, Error>) {
        self.response = response
        self.pieces = pieces
    }
}

/// Sends one request whose answer is heard as it arrives. Like `HTTPTransport` for whole answers, clients take one, so
/// tests and Debug UI scenarios answer without the network (`ScriptedTransport`).
public protocol EventStreamTransport: Sendable {
    func open(_ request: URLRequest) async throws -> EventStream
}

/// The network, with the same rules as `URLSessionTransport`: nothing kept, no redirects. A connection that says nothing
/// for longer than `silence` counts as cut; the server sends a comment every 15 seconds.
public final class URLSessionEventStreams: EventStreamTransport, @unchecked Sendable {
    public static let shared = URLSessionEventStreams()

    private let silence: TimeInterval

    public init(silence: TimeInterval = 45) {
        self.silence = silence
    }

    public func open(_ request: URLRequest) async throws -> EventStream {
        var request = request
        request.timeoutInterval = silence
        let listener = Listener()
        // A session of its own, because the answer goes to the session's delegate. It ends with its one request.
        let session = URLSession(configuration: URLSessionTransport.configuration(timeout: silence), delegate: listener,
                                 delegateQueue: nil)
        let task = session.dataTask(with: request)
        return try await withTaskCancellationHandler {
            try await listener.start(task, in: session)
        } onCancel: {
            task.cancel()
            // A task cancelled before it began may never say that it ended.
            listener.end(CancellationError())
        }
    }

    private final class Listener: NSObject, URLSessionDataDelegate, @unchecked Sendable {
        private let lock = NSLock()
        private var head: CheckedContinuation<EventStream, Error>?
        private var body: AsyncThrowingStream<Data, Error>.Continuation?
        private var hasEnded = false

        func start(_ task: URLSessionDataTask, in session: URLSession) async throws -> EventStream {
            try await withCheckedThrowingContinuation { continuation in
                lock.lock()
                let isOver = hasEnded
                if !isOver { head = continuation }
                lock.unlock()
                if isOver {
                    session.invalidateAndCancel()
                    return continuation.resume(throwing: CancellationError())
                }
                task.resume()
                session.finishTasksAndInvalidate()
            }
        }

        func end(_ error: Error?) {
            lock.lock()
            let (head, body) = (head, body)
            self.head = nil
            self.body = nil
            hasEnded = true
            lock.unlock()
            head?.resume(throwing: error ?? URLError(.badServerResponse))
            body?.finish(throwing: error)
        }

        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
            completionHandler(nil)
        }

        func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
            guard let response = response as? HTTPURLResponse else { return completionHandler(.cancel) }
            let (pieces, body) = AsyncThrowingStream<Data, Error>.makeStream()
            body.onTermination = { _ in dataTask.cancel() }
            lock.lock()
            let head = head
            self.head = nil
            if head != nil { self.body = body }
            lock.unlock()
            head?.resume(returning: EventStream(response: response, pieces: pieces))
            completionHandler(.allow)
        }

        func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
            lock.lock()
            let body = body
            lock.unlock()
            body?.yield(data)
        }

        func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
            end(error)
        }
    }
}
