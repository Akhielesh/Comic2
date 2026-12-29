import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Sends a report once. Signed out works; a signed-in person's report carries their session, and one whose session is
/// over is still sent, without it.
public struct ComicReportClient: Sendable {
    private let transport: any HTTPTransport
    private let keeper: AccountKeeper?

    public init(transport: any HTTPTransport, keeper: AccountKeeper? = nil) {
        self.transport = transport
        self.keeper = keeper
    }

    /// `check` is the person check's token. `submission` names this report: DreamStream's feedback takes the same one
    /// twice as one report.
    public func send(_ report: ComicReport, check: Redacted<String>?, submission: UUID) async throws {
        let request = try Self.request(for: report, check: check, submission: submission)
        guard let access = await session() else { return try await post(request, access: nil) }
        do {
            try await post(request, access: access)
        } catch let failure as APIFailure where failure.status == 401 {
            // Refused before anything was kept, so sending it again makes no second report.
            try await post(request, access: await session(after: access))
        }
    }

    private func session(after refused: Redacted<String>? = nil) async -> Redacted<String>? {
        guard let keeper else { return nil }
        let tokens: AccountTokens?
        if let refused {
            tokens = try? await keeper.renew(after: refused)
        } else {
            tokens = try? await keeper.current()
        }
        // A session that still owes its two-step code is not signed in yet.
        guard let tokens, !tokens.owesCode else { return nil }
        return tokens.access
    }

    private func post(_ request: URLRequest, access: Redacted<String>?) async throws {
        var request = request
        if let access { request.setValue("Bearer \(access.value)", forHTTPHeaderField: "Authorization") }
        let (data, response) = try await transport.send(request)
        guard (200..<300).contains(response.statusCode) else { throw APIFailure(response: response, body: data) }
    }

    private struct Report: Encodable {
        let reason: String
        let pageN: Int?
        let note: String?
        let turnstileToken: String?
    }

    private struct Feedback: Encodable {
        let submissionId: String
        let kind = "feedback"
        let category = "Other"
        let comment: String
        let images: [String] = []
    }

    static func request(for report: ComicReport, check: Redacted<String>?, submission: UUID) throws -> URLRequest {
        let path: String
        let body: Data
        if report.subject.isOriginal {
            path = "telemetry/reports"
            body = try JSONEncoder().encode(Feedback(submissionId: submission.uuidString.lowercased(),
                                                     comment: report.feedback))
        } else {
            path = "comic/public/s/\(report.subject.slug)/report"
            body = try JSONEncoder().encode(Report(reason: report.reason.rawValue, pageN: report.page,
                                                   note: report.note.isEmpty ? nil : report.note,
                                                   turnstileToken: check?.value))
        }
        var request = URLRequest(url: DreamStreamHosts.apiURL(path))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = body
        return request
    }
}
