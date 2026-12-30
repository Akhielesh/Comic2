import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Reads and calls as the signed-in person: their comics and covers, the Studio hand-off, and the account's standing.
/// The access token goes only to DreamStream's API and data service, and no request has an Origin header.
///
/// A refused request (401) is asked again once with a renewed session. Only the account service can end the session: when
/// it says so, `AccountKeeper.Ending.signedOut` is thrown and the kept session is gone.
public struct SignedInAPI: Sendable {
    public let keeper: AccountKeeper
    private let transport: any HTTPTransport
    let service: AccountServiceClient
    let sleep: QuietRetry.Sleep

    public init(keeper: AccountKeeper, transport: any HTTPTransport, service: AccountServiceClient,
                sleep: @escaping QuietRetry.Sleep = QuietRetry.taskSleep) {
        self.keeper = keeper
        self.transport = transport
        self.service = service
        self.sleep = sleep
    }

    // MARK: My comics

    /// Every comic the person has, in My comics' order. There is no list route on the API: like the web's dashboard,
    /// this reads the listing columns through the data service, where row-level security returns the person's own rows.
    /// The stages come from a second read; without it the cards say what the listing knows, and what waited for the person
    /// in `before`, the last list, still does.
    public func myComics(after before: [MyComic] = []) async throws -> [MyComic] {
        async let stages = try? await self.stages()
        var comics = try await listings()
        guard let known = await stages else { return MyComic.ordered(MyComic.withoutStages(comics, after: before)) }
        for index in comics.indices {
            guard let row = known[comics[index].id] else {
                comics[index].isIssue = false
                continue
            }
            comics[index].stage = row.stage
            comics[index].set = row.set
            comics[index].isIssue = row.isIssue
            comics[index].needsYou = row.needsYou
            comics[index].attention = row.attention
            comics[index].isWorking = row.isWorking
        }
        return MyComic.ordered(comics)
    }

    static let pageSize = 200
    /// Far more comics than anyone has; a server that never ends its pages cannot hold the app here.
    private static let mostPages = 25

    private func listings() async throws -> [MyComic] {
        struct Row: Decodable {
            let id: String
            let name: String?
            let is_public: Bool?
            let updated_at: String?
            let pages: Int?
            let drawn: Int?
            let cover: String?
            let panel: String?
            let page: String?
            let slug: String?
        }
        let rows: [Row] = try await allRows(
            "projects",
            select: "id,name,is_public,updated_at,pages:state->studioPages,drawn:state->studioRendered,"
                + "cover:state->>coverImageId,panel:state->panels->0->>imageId,"
                + "page:state->pageStudio->pages->0->>imageId,slug:state->>shareSlug",
            order: "updated_at.desc,id"
        )
        return rows.compactMap { row in
            guard HandoffPath.isComicID(row.id) else { return nil }
            // A classic comic without a cover shows its first drawn picture, as on the web.
            let cover = [row.cover, row.panel, row.page].lazy.compactMap(AccountUser.filled).first
            return MyComic(id: row.id.lowercased(), name: row.name ?? "",
                           updatedAt: row.updated_at.flatMap(ServerDate.read) ?? .distantPast,
                           isPublic: row.is_public ?? false, slug: AccountUser.filled(row.slug), cover: cover,
                           pages: row.pages, drawn: row.drawn)
        }
    }

    struct StageRow: Decodable {
        private struct Activity: Decodable {
            let v: Int?
            let attention: String?
            let working: Bool?
            let stage: ComicStage?
            let set: ComicSet?
            /// Nil when what it says of a series, or of being one, does not read.
            let isIssue: Bool?

            private enum Key: String, CodingKey { case v, attention, working, stage, set, series }

            init(from decoder: Decoder) throws {
                let values = try decoder.container(keyedBy: Key.self)
                v = try? values.decodeIfPresent(Int.self, forKey: .v)
                attention = try? values.decodeIfPresent(String.self, forKey: .attention)
                working = try? values.decodeIfPresent(Bool.self, forKey: .working)
                stage = try? values.decodeIfPresent(ComicStage.self, forKey: .stage)
                set = try? values.decodeIfPresent(ComicSet.self, forKey: .set)
                func says(_ key: Key) -> Bool { values.contains(key) && (try? values.decodeNil(forKey: key)) != true }
                isIssue = says(.set) && set == nil ? nil : says(.series)
            }
        }

        private struct Listing: Decodable {
            let activity: Activity?
            let gate: String?
            let plan: String?
            let draft: String?
            let lastCard: String?
        }

        let id: String
        let stage: ComicStage?
        let set: ComicSet?
        let isIssue: Bool?
        let needsYou: Bool
        let attention: ComicAttention?
        let isWorking: Bool

        private enum Key: String, CodingKey { case project_id, listing }

        init(from decoder: Decoder) throws {
            let values = try decoder.container(keyedBy: Key.self)
            id = try values.decode(String.self, forKey: .project_id)
            let listing = try? values.decodeIfPresent(Listing.self, forKey: .listing)
            if let activity = listing?.activity, activity.v == 1 {
                stage = activity.stage
                set = activity.set
                isIssue = activity.isIssue
                // A question from before the comic came out waits for nobody, as on the web. What is saved with a comic
                // nobody opens again still names it.
                let isOldQuestion = activity.attention == "question" && activity.stage?.isPublished == true
                needsYou = activity.attention != nil && !isOldQuestion
                // One this version does not know still waits; the card only cannot say for what.
                attention = isOldQuestion ? nil : activity.attention.flatMap(ComicAttention.init(rawValue:))
                isWorking = activity.working ?? false
            } else {
                // A comic saved before summaries: the same four facts the web reads "Needs you" from.
                stage = nil
                set = nil
                isIssue = listing != nil && listing?.activity == nil ? false : nil
                let isPlanToRead = listing?.plan == "draft"
                    && (listing?.lastCard == "plan" || listing?.lastCard == "breakdown" || listing?.draft == "review")
                attention = listing?.gate == "open" ? .approval
                    : listing?.draft == "interrupted" ? .interrupted : isPlanToRead ? .plan : nil
                needsYou = attention != nil
                isWorking = listing?.draft == "planning"
            }
        }
    }

    private func stages() async throws -> [String: StageRow] {
        let rows: [StageRow] = try await allRows("comic_docs", select: "project_id,listing",
                                                 order: "updated_at.desc,project_id")
        return Dictionary(rows.map { ($0.id.lowercased(), $0) }, uniquingKeysWith: { first, _ in first })
    }

    private func allRows<Row: Decodable>(_ table: String, select: String, order: String) async throws -> [Row] {
        var all: [Row] = []
        for page in 0..<Self.mostPages {
            let rows: [Row] = try await read { tokens in
                service.restRequest(table, query: [
                    URLQueryItem(name: "select", value: select),
                    URLQueryItem(name: "user_id", value: "eq.\(tokens.user.id)"),
                    URLQueryItem(name: "order", value: order),
                    URLQueryItem(name: "limit", value: String(Self.pageSize)),
                    URLQueryItem(name: "offset", value: String(page * Self.pageSize))
                ], access: tokens.access)
            }
            all += rows
            if rows.count < Self.pageSize { break }
        }
        return all
    }

    /// A card-sized picture of a comic's cover. The address the server signs lasts minutes and is not kept.
    public func cover(_ path: String) async throws -> Data {
        struct Answer: Decodable { let url: String }
        let answer: Answer = try await read { tokens in
            Self.apiRequest("system/image-url", query: [
                URLQueryItem(name: "path", value: path),
                URLQueryItem(name: "w", value: "640"),
                URLQueryItem(name: "q", value: "75")
            ], access: tokens.access)
        }
        guard let url = URL(string: answer.url), url.scheme == "https" else { throw SignInProblem.unavailable }
        let (data, response) = try await transport.send(URLRequest(url: url))
        guard response.statusCode == 200 else { throw APIFailure(response: response, body: Data()) }
        return data
    }

    /// The service deleted nothing.
    public struct ComicNotDeleted: Error {}

    /// Deletes one of the person's own comics for good, as the web does: that one row, and only while it is theirs. Sent
    /// once, whatever comes of it. The service answers with what it deleted, and an empty answer means nothing was.
    public func deleteComic(_ id: String, of person: String) async throws {
        struct Row: Decodable { let id: String }
        guard HandoffPath.isComicID(id) else { throw ComicNotDeleted() }
        let data = try await send(policy: .once) { tokens in
            // The session can be somebody else's by the time it is asked.
            guard tokens.user.id == person else { throw AccountKeeper.Ending.signedOut }
            var request = service.restRequest("projects", query: [
                URLQueryItem(name: "id", value: "eq.\(id)"),
                URLQueryItem(name: "user_id", value: "eq.\(person)"),
                URLQueryItem(name: "select", value: "id")
            ], access: tokens.access)
            request.httpMethod = "DELETE"
            request.setValue("return=representation", forHTTPHeaderField: "Prefer")
            return request
        }
        let gone = try JSONDecoder().decode([Row].self, from: data)
        guard gone.contains(where: { $0.id.lowercased() == id.lowercased() }) else { throw ComicNotDeleted() }
    }

    /// Whether `error` says for certain that nothing was deleted. An answer that was lost may have been a yes, and an empty
    /// one can mean that the comic went from another device: then only the list can tell.
    public static func isRefusedDeletion(_ error: any Error) -> Bool {
        (error as? APIFailure).map { $0.status <= 500 } ?? false
    }

    // MARK: Account

    /// The @name and the photo, which live in the public profile; nil when the person has none yet.
    public func publicProfile() async throws -> PublicProfile? {
        struct Row: Decodable {
            let username: String?
            let avatar_url: String?
        }
        let rows: [Row] = try await read { tokens in
            service.restRequest("profiles", query: [
                URLQueryItem(name: "select", value: "username,avatar_url"),
                URLQueryItem(name: "id", value: "eq.\(tokens.user.id)")
            ], access: tokens.access)
        }
        return rows.first.map {
            PublicProfile(username: AccountUser.filled($0.username), avatarURL: AvatarAddress.own($0.avatar_url))
        }
    }

    public func deletion() async throws -> AccountDeletion {
        try await read { Self.apiRequest("account/deletion", access: $0.access) }
    }

    public enum KeepAnswer: Sendable, Equatable {
        case kept(AccountDeletion)
        /// The permanent deletion has begun meanwhile.
        case tooLate
    }

    public func keepAccount() async throws -> KeepAnswer {
        do {
            let data = try await send(policy: .idempotent) { tokens in
                var request = Self.apiRequest("account/deletion/cancel", access: tokens.access)
                request.httpMethod = "POST"
                return request
            }
            return .kept(try JSONDecoder().decode(AccountDeletion.self, from: data))
        } catch let failure as APIFailure where failure.status == 409 && failure.code == "PURGING" {
            return .tooLate
        }
    }

    // MARK: The Studio

    /// A single-use sign-in address for the embedded Studio. Sent once: the Studio asks again itself if it needs to.
    public func handoff(_ request: StudioHandoffRequest) async -> StudioHandoffAnswer {
        struct Body: Encodable {
            let to = "comics"
            let path: String
            let sn: String
        }
        struct Answer: Decodable {
            let ok: Bool
            let url: Redacted<String>
        }
        do {
            let body = try JSONEncoder().encode(Body(path: HandoffPath.allowed(request.path), sn: request.nonce))
            let data = try await send(policy: .once) { tokens in
                var request = Self.apiRequest("auth/handoff", access: tokens.access)
                request.httpMethod = "POST"
                request.httpBody = body
                request.setValue("application/json", forHTTPHeaderField: "Content-Type")
                return request
            }
            let answer = try JSONDecoder().decode(Answer.self, from: data)
            guard answer.ok, let url = HandoffPath.signInURL(answer.url.value, nonce: request.nonce) else {
                return .unavailable
            }
            return .url(url)
        } catch is AccountKeeper.Ending {
            return .signedOut
        } catch {
            return .unavailable
        }
    }

    // MARK: Requests (the account's other pages use them too)

    static func apiRequest(_ path: String, query: [URLQueryItem] = [],
                           access: Redacted<String>) -> URLRequest {
        var request = URLRequest(url: DreamStreamHosts.apiURL(path, query: query))
        request.setValue("Bearer \(access.value)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        return request
    }

    func read<Answer: Decodable>(_ request: (AccountTokens) throws -> URLRequest) async throws -> Answer {
        try JSONDecoder().decode(Answer.self, from: try await send(policy: .safe, request))
    }

    /// `request` may throw to send nothing: the session can be another one by the time it is asked. `sleep` waits between
    /// the tries in the place of the client's own.
    func send(policy: RequestPolicy, sleep: QuietRetry.Sleep? = nil,
              _ request: (AccountTokens) throws -> URLRequest) async throws -> Data {
        try await QuietRetry.run(policy: policy, sleep: sleep ?? self.sleep) {
            let tokens = try await signedIn(keeper.current())
            let (data, response) = try await transport.send(request(tokens))
            if (200..<300).contains(response.statusCode) { return data }
            guard response.statusCode == 401 else { throw APIFailure(response: response, body: data) }
            // Refused before anything was done, so asking again is safe for every kind of request.
            let renewed = try await signedIn(keeper.renew(after: tokens.access))
            let (second, answer) = try await transport.send(request(renewed))
            guard (200..<300).contains(answer.statusCode) else { throw APIFailure(response: answer, body: second) }
            return second
        }
    }

    /// A session that still owes its two-step code is not signed in yet.
    func signedIn(_ tokens: AccountTokens) throws -> AccountTokens {
        guard !tokens.owesCode else { throw AccountKeeper.Ending.signedOut }
        return tokens
    }
}
