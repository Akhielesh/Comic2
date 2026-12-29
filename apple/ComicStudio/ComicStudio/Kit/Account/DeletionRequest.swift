import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Why the account was not deleted, or that nobody can tell yet, in the sheet's words.
public enum DeletionProblem: Error, Sendable, Equatable {
    /// The server did not take the typed word (400 `CONFIRM_REQUIRED`).
    case notConfirmed
    /// This server cannot delete accounts yet (503 `NOT_AVAILABLE`).
    case notAvailable
    case tooManyTries
    case unreachable
    /// The answer was lost or left it open, and asking what became of the request brought none either.
    case unknown

    public var message: String {
        let reason: String
        switch self {
        case .unreachable: return "Your account wasn’t deleted: we couldn’t reach it. Try again."
        case .unknown:
            return "We couldn’t find out if your account is set to be deleted. Check your connection and try again."
        case .notConfirmed: reason = DeletionWords.confirmLabel + "."
        case .notAvailable:
            reason = "Deleting an account isn’t available here yet. Write to \(SupportMail.address) and we’ll do it for you."
        case .tooManyTries: reason = "That was too many tries. Wait a few minutes, then try again."
        }
        return "Your account wasn’t deleted. " + reason
    }

    /// What a failed request says for certain; nil when the account may be set to be deleted all the same.
    static func certain(_ error: Error) -> DeletionProblem? {
        if let failure = error as? APIFailure {
            switch (failure.status, failure.code) {
            case (400, "CONFIRM_REQUIRED"): return .notConfirmed
            case (503, "NOT_AVAILABLE"): return .notAvailable
            case (429, _): return .tooManyTries
            case (408, _): return nil
            // Refused before anything was done. The 503 is the sign-in check's, which comes before the route.
            case (400..<500, _), (503, "AUTH_PROVIDER_UNAVAILABLE"): return .unreachable
            default: return nil
            }
        }
        switch (error as? URLError)?.code {
        // No connection was ever made. Being offline is not one of these: it can also begin while the answer is due.
        case .cannotFindHost, .dnsLookupFailed, .cannotConnectToHost: return .unreachable
        default: return nil
        }
    }
}

/// What came of asking for an account to be deleted.
public enum DeletionOutcome: Sendable, Equatable {
    /// It is set to be deleted, and the server has ended every session it had.
    case scheduled(AccountDeletion)
    /// The session is over. When that leaves it open what became of a request, its `DeletionDoubt` is still there.
    case signedOut
    case problem(DeletionProblem)
}

extension SignedInAPI {
    /// What the sheet's extra lines need, and the status that comes with them. An odd value costs only its own part.
    public func deletionDetails() async throws -> (status: AccountDeletion, details: DeletionDetails) {
        struct Answer: Decodable {
            let status: AccountDeletion?
            let details: DeletionDetails?

            private enum Key: String, CodingKey { case details }

            init(from decoder: Decoder) throws {
                let values = try decoder.container(keyedBy: Key.self)
                status = try? AccountDeletion(from: decoder)
                details = try? values.decodeIfPresent(DeletionDetails.self, forKey: .details)
            }
        }
        let answer: Answer = try await read {
            Self.apiRequest("account/deletion", query: [URLQueryItem(name: "details", value: "1")], access: $0.access)
        }
        return (answer.status ?? AccountDeletion(isAvailable: false, state: .none), answer.details ?? DeletionDetails())
    }

    /// Asks for `account` to be deleted, with the word as it was typed. The request is sent once: when its answer is
    /// lost, the account's status says what became of it, read for at most `seconds`. `doubt` keeps the request until
    /// that is known; while an earlier one is in it, the status is read before anything is asked again.
    public func deleteAccount(_ account: String, typed: String, doubt: DeletionDoubt,
                              within seconds: Double = 20) async -> DeletionOutcome {
        struct Body: Encodable { let confirm: String }
        if doubt.request(of: account) != nil {
            let earlier = await deletionOutcome(of: account, doubt: doubt, within: seconds)
            // Only a status that says it was not asked for makes asking again right.
            guard earlier == .problem(.unreachable) else { return earlier }
        }
        do {
            // A session that cannot be renewed fails here, where it is certain that nothing was asked.
            _ = try await keeper.current()
        } catch {
            return error is AccountKeeper.Ending ? .signedOut : .problem(.unreachable)
        }
        let asked = doubt.begin(account)
        do {
            let body = try JSONEncoder().encode(Body(confirm: typed))
            let data = try await send(policy: .once) { tokens in
                var request = try Self.deletionRequest(of: account, as: tokens)
                request.httpMethod = "POST"
                request.httpBody = body
                request.setValue("application/json", forHTTPHeaderField: "Content-Type")
                return request
            }
            if let status = try? JSONDecoder().decode(AccountDeletion.self, from: data), status.needsAnswer {
                doubt.settle(asked)
                return .scheduled(status)
            }
        } catch is AccountKeeper.Ending {
            // Refused for its session, so it was never done.
            doubt.settle(asked)
            return .signedOut
        } catch {
            if let problem = DeletionProblem.certain(error) {
                doubt.settle(asked)
                return .problem(problem)
            }
        }
        return await deletionOutcome(of: account, doubt: doubt, within: seconds)
    }

    /// What became of a request whose answer was lost. It only reads.
    public func deletionOutcome(of account: String, doubt: DeletionDoubt,
                                within seconds: Double = 20) async -> DeletionOutcome {
        let asked = doubt.request(of: account)
        do {
            let status = try await withThrowingTaskGroup(of: AccountDeletion?.self) { group in
                group.addTask {
                    let status: AccountDeletion = try await read { try Self.deletionRequest(of: account, as: $0) }
                    return status
                }
                group.addTask {
                    try await Task.sleep(for: .seconds(seconds))
                    return nil
                }
                defer { group.cancelAll() }
                return try await group.next() ?? nil
            }
            guard let status else { return .problem(.unknown) }
            doubt.settle(asked)
            return status.needsAnswer ? .scheduled(status) : .problem(.unreachable)
        } catch is AccountKeeper.Ending {
            return .signedOut
        } catch {
            return .problem(.unknown)
        }
    }

    /// Made only with the session of the account the person was looking at: by the time it is sent, somebody else may
    /// have signed in.
    private static func deletionRequest(of account: String, as tokens: AccountTokens) throws -> URLRequest {
        guard tokens.user.id == account else { throw AccountKeeper.Ending.signedOut }
        return apiRequest("account/deletion", access: tokens.access)
    }
}
