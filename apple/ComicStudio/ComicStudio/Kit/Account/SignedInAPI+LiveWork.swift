import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

extension SignedInAPI {
    /// Hears the work going on in one of the person's comics until the server ends the stream. It only listens: the
    /// request starts nothing and spends nothing (`{"kind":"attach"}`, docs/ios/README.md § 3.1). A stream that ends
    /// without saying so was cut, and throws as a lost connection does.
    ///
    /// Like every request here it goes only to DreamStream's API, and a refused one (401) is asked again once with a
    /// renewed session.
    public func hearWork(on comic: UUID, over streams: any EventStreamTransport,
                         _ hear: @escaping @Sendable (LiveWorkNews) async -> Void) async throws -> LiveWorkEnd {
        let tokens = try await signedIn(keeper.current())
        var stream = try await streams.open(Self.attachRequest(comic, access: tokens.access))
        if stream.response.statusCode == 401 {
            let renewed = try await signedIn(keeper.renew(after: tokens.access))
            stream = try await streams.open(Self.attachRequest(comic, access: renewed.access))
        }
        guard stream.response.statusCode == 200 else { throw APIFailure(response: stream.response, body: Data()) }
        guard APIFailure.header("Content-Type", in: stream.response)?.lowercased().hasPrefix("text/event-stream") == true else {
            // Something in between answered in the server's place.
            throw URLError(.cannotParseResponse)
        }
        var parser = ServerSentEventParser()
        do {
            for try await piece in stream.pieces {
                for event in parser.feed(piece) {
                    switch LiveWorkEvent(event) {
                    case .news(let news)?: await hear(news)
                    case .end(let end)?: return end
                    case nil: break
                    }
                }
            }
        } catch {
            // However the system names it, an answer that had begun and then broke off was cut.
        }
        try Task.checkCancellation()
        throw URLError(.networkConnectionLost)
    }

    static func attachRequest(_ comic: UUID, access: Redacted<String>) -> URLRequest {
        var request = apiRequest("comic/projects/" + comic.uuidString.lowercased() + "/stream", access: access)
        request.httpMethod = "POST"
        request.httpBody = Data(#"{"kind":"attach"}"#.utf8)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
        return request
    }
}
