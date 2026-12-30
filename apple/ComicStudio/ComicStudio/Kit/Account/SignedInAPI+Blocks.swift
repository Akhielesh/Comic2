import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Blocking a comic's creator: three database functions, asked as the signed-in person. The app names the comic, and the
/// service knows whose it is. The answer tells neither who that is nor what else they have but public comics.
extension SignedInAPI {
    private struct NoWords: Encodable {}
    private struct Comic: Encodable { let p_slug: String }
    private struct Block: Encodable { let p_id: String }

    static let blockedCreatorsPath = "rpc/comic_blocked_creators"
    /// The database's code for a comic whose creator cannot be blocked.
    private static let refusal = "22023"

    public func blockedCreators(of person: String, policy: RequestPolicy = .safe) async throws -> BlockedCreators {
        try BlockedCreators(answer: try await ask(Self.blockedCreatorsPath, NoWords(), for: person, policy: policy))
    }

    /// Does what the person asked for and says what is true afterwards. It is sent once: when no clear answer comes, it is
    /// not sent again, and the list tells whether it was done. Throws only when the session is over.
    public func change(_ wish: BlockWish, in blocking: CreatorBlocking,
                       for person: String) async throws -> (blocking: CreatorBlocking, outcome: BlockOutcome) {
        var next = blocking
        var wasTaken = false
        do {
            switch wish {
            case .block(let slug, _):
                _ = try await ask("rpc/comic_block_creator", Comic(p_slug: slug), for: person, policy: .once)
            case .unblock(let entry):
                if let id = try await id(of: entry, for: person) {
                    _ = try await ask("rpc/comic_unblock_creator", Block(p_id: id), for: person, policy: .once)
                }
            }
            wasTaken = true
        } catch let ending as AccountKeeper.Ending {
            throw ending
        } catch {
            if LibraryTrouble(error) == .offline { return (blocking, .needsConnection) }
            if (error as? APIFailure)?.code == Self.refusal { return (blocking, .refused) }
        }
        do {
            next.took(try await blockedCreators(of: person, policy: .once))
        } catch let ending as AccountKeeper.Ending {
            throw ending
        } catch {
            next.missed(error)
            guard wasTaken else { return (next, .failed) }
            next.believe(wish)
        }
        return (next, next.fulfils(wish) ? .done : .failed)
    }

    /// Nil when there is no such block any more.
    private func id(of entry: BlockedCreators.Entry, for person: String) async throws -> String? {
        guard !entry.isListed else { return entry.id }
        let list = try await blockedCreators(of: person, policy: .once)
        return entry.slugs.lazy.compactMap { list.entry(over: $0)?.id }.first
    }

    private func ask(_ path: String, _ words: some Encodable, for person: String,
                     policy: RequestPolicy) async throws -> Data {
        let body = try JSONEncoder().encode(words)
        return try await send(policy: policy) { tokens in
            Self.question(service.restRequest(path, access: try tokens.of(person).access), body)
        }
    }

    fileprivate static func question(_ request: URLRequest, _ body: Data) -> URLRequest {
        var request = request
        request.httpMethod = "POST"
        request.httpBody = body
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        return request
    }
}

extension CreatorBlocking {
    /// Whether creators can be blocked, for somebody who is signed out and may want to sign in for it. The list is for
    /// signed-in people only, so a service that has it refuses, and one without it knows no such function. Nil when the
    /// answer is neither.
    public static func isOffered(over transport: any HTTPTransport) async throws -> Bool? {
        let service = AccountServiceClient(transport: transport)
        let question = SignedInAPI.question(service.restRequest(SignedInAPI.blockedCreatorsPath,
                                                                access: Redacted(ComicCatalogAPI.anonymousKey)),
                                            Data("{}".utf8))
        let (data, response) = try await transport.send(question)
        if (200..<300).contains(response.statusCode) { return true }
        let refusal = APIFailure(response: response, body: data)
        if refusal.status == 404 { return false }
        // The database's own codes have five characters; those of the service in front of it are longer.
        return (400..<500).contains(refusal.status) && refusal.code?.count == 5 ? true : nil
    }
}
