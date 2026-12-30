import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Sends one request and returns the answer as it arrived, whatever its status. Every client takes one, so tests and
/// Debug UI scenarios can answer without the network (`ScriptedTransport`).
public protocol HTTPTransport: Sendable {
    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse)
}

/// The network: an ephemeral session with no cookies, no URL cache, no stored credentials and no redirects (a 3xx
/// comes back as the answer, so callers that check the final URL and status refuse it), with a 20-second timeout.
public final class URLSessionTransport: HTTPTransport, @unchecked Sendable {
    /// One shared session for the app's clients, so requests reuse connections instead of making a session each.
    public static let shared = URLSessionTransport()

    private let session: URLSession

    public init(timeout: TimeInterval = 20) {
        session = URLSession(configuration: Self.configuration(timeout: timeout), delegate: RedirectRefusal(),
                             delegateQueue: nil)
    }

    /// What every request of the app's goes by: nothing of it is kept.
    static func configuration(timeout: TimeInterval) -> URLSessionConfiguration {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.httpCookieAcceptPolicy = .never
        configuration.urlCredentialStorage = nil
        configuration.timeoutIntervalForRequest = timeout
        return configuration
    }

    deinit {
        session.finishTasksAndInvalidate()
    }

    public func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        return (data, http)
    }

    private final class RedirectRefusal: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
            completionHandler(nil)
        }
    }
}
