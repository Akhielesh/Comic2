import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

extension SignedInAPI {
    /// One of the person's own comics, ready to read, with links that open its pictures for a few minutes
    /// (docs/ios/README.md § 2.1). It only reads: nothing is saved, drawn or spent. With `audio` the links of that
    /// edition's recordings come along. Nil when only the web's reader knows the form of the answer.
    ///
    /// `sleep` waits between the tries of a `.safe` request in the place of the client's own.
    public func ownComic(_ comic: UUID, of person: String, audio: String? = nil, policy: RequestPolicy,
                         sleep: QuietRetry.Sleep? = nil) async throws -> OwnComicManifest? {
        let id = comic.uuidString.lowercased()
        let data = try await send(policy: policy, sleep: sleep) { tokens in
            // The session can be somebody else's by the time it is asked.
            guard tokens.user.id == person else { throw AccountKeeper.Ending.signedOut }
            return Self.apiRequest("comic/projects/" + id + "/reading",
                                   query: audio.map { [URLQueryItem(name: "audio", value: $0)] } ?? [],
                                   access: tokens.access)
        }
        guard let manifest = try OwnComicManifest(answer: data) else { return nil }
        guard manifest.comic.id.lowercased() == id else { throw OwnComicManifest.Unreadable() }
        return manifest
    }
}
