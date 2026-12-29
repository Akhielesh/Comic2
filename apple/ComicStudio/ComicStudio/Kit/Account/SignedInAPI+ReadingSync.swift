import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The reading places in the person's account: one database function, asked as that person, as on the web
/// (`services/libraryReadingSync.ts`). It compares `p_owner` with the session again, so a sign-in in between fails.
extension SignedInAPI {
    private struct Question: Encodable {
        let p_owner: String
        let p_action: String
        var p_epoch: String?
        var p_slug: String?
        var p_page: Int?
        var p_last_page: Int?
        var p_revision: Int?
    }

    /// Each of these may arrive twice: a consent that has ended is not acted on again. Somebody may be waiting at the
    /// switch, so a dropped connection gets one more try, and then the answer is that there is none.
    public func readingSync(_ action: ReadingSyncAction, epoch: String?, for person: String) async throws -> SyncedReading {
        let question = Question(p_owner: person, p_action: action.rawValue, p_epoch: epoch)
        let sleep = self.sleep
        let data = try await QuietRetry.run(policy: .idempotent, sleep: { seconds in
            guard seconds <= 1 else { throw SignInProblem.unavailable }
            try await sleep(seconds)
        }, {
            try await ask(question, as: person)
        })
        return try SyncedReading(answer: data)
    }

    /// Sent once. When no answer comes, the page may have been saved all the same.
    public func savePlace(_ save: PlaceSave, for person: String) async throws -> PlaceSave.Answer {
        struct Answer: Decodable {
            let saved: Bool
            let revision: Int?
        }
        let data = try await ask(Question(p_owner: person, p_action: "save", p_epoch: save.epoch, p_slug: save.comic,
                                          p_page: save.page, p_last_page: save.lastPage, p_revision: save.revision),
                                 as: person)
        let answer = try JSONDecoder().decode(Answer.self, from: data)
        guard answer.saved, let revision = answer.revision else { return .refused }
        return .saved(revision: revision)
    }

    private func ask(_ question: Question, as person: String) async throws -> Data {
        let body = try JSONEncoder().encode(question)
        return try await send(policy: .once) { tokens in
            var request = service.restRequest("rpc/comic_reader_library", access: try tokens.of(person).access)
            request.httpMethod = "POST"
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            return request
        }
    }
}
