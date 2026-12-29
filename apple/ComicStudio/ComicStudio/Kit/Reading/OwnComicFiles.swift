import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Fetches the pictures of the person's own comic while they read it, through links that last a few minutes. Files come
/// into memory only, straight from the storage and without the person's session.
///
/// The server is asked for new links only when a file needs one and the person has just done something for it
/// (`OwnReadingPermit`). Everybody who waits for new links waits for the same answer.
public actor OwnComicFiles {
    /// Asks the server for the comic again, once. Nil is an answer this version of the app does not know.
    public typealias Ask = @Sendable () async throws -> OwnComicManifest?

    public enum News: Sendable {
        /// The comic has changed since it was opened.
        case changed(OwnComicManifest)
        /// The server was asked, and did not give the comic.
        case failed(OwnComicOutcome)
    }

    /// There is no link for the file now. Only the page it belongs to goes without.
    public struct NoLink: Error, Equatable {
        public init() {}
    }

    public static let largestPicture = 32 * 1024 * 1024

    private let transport: any HTTPTransport
    private let permit: OwnReadingPermit
    private let now: @Sendable () -> ContinuousClock.Instant
    private let ask: Ask
    private let hear: @Sendable (News) -> Void

    private var links: OwnComicLinks?
    private var version: String?
    /// Counts the answers, so that a refusal is held against the one whose link it was.
    private var answer = 0
    private var renewal: Task<Void, any Error>?
    private var isClosed = false

    public init(transport: any HTTPTransport, permit: OwnReadingPermit,
                now: @escaping @Sendable () -> ContinuousClock.Instant = { ContinuousClock.now },
                ask: @escaping Ask, hear: @escaping @Sendable (News) -> Void) {
        self.transport = transport
        self.permit = permit
        self.now = now
        self.ask = ask
        self.hear = hear
    }

    /// The comic as it was opened.
    public func open(_ manifest: OwnComicManifest) {
        guard !isClosed else { return }
        take(manifest)
    }

    /// The reader has closed, or the comic is somebody else's now. Nothing of it stays, and nothing more comes.
    public func close() {
        isClosed = true
        renewal?.cancel()
        renewal = nil
        links = nil
        version = nil
    }

    public func picture(_ file: OwnComicFile) async throws -> Data {
        let permit = permit
        let data = try await fetch(file) { permit.take(for: file) }
        guard data.count <= Self.largestPicture else { throw URLError(.dataLengthExceedsMaximum) }
        return data
    }

    // MARK: Links

    /// `mayAsk` is looked at only when new links are needed and nobody is asking for them yet.
    private func fetch(_ file: OwnComicFile, mayAsk: () -> Bool) async throws -> Data {
        var hasNewLinks = false
        while true {
            try Task.checkCancellation()
            guard !isClosed else { throw CancellationError() }
            if let link = links?.link(to: file, at: now()) {
                let asked = answer
                let (data, response) = try await transport.send(URLRequest(url: link.value))
                if response.statusCode == 200 { return data }
                guard OwnComicLinks.isRefusal(response.statusCode) else {
                    throw APIFailure(response: response, body: Data())
                }
                // New links may have come meanwhile: they are not the ones that were refused.
                if asked == answer {
                    links?.refuse(file)
                } else if !hasNewLinks {
                    hasNewLinks = true
                    continue
                }
            }
            // A link that is refused again is not asked for again.
            guard !hasNewLinks else { throw NoLink() }
            guard renewal != nil || mayAsk() else { throw NoLink() }
            try await renewed()
            hasNewLinks = true
        }
    }

    private func renewed() async throws {
        if let renewal { return try await renewal.value }
        // Its own task: a page that is turned away does not end what the others wait for.
        let task = Task { try await renew() }
        renewal = task
        try await task.value
    }

    private func renew() async throws {
        defer { if !isClosed { renewal = nil } }
        do {
            let manifest = try await ask()
            guard !isClosed else { throw CancellationError() }
            guard let manifest else { throw NoLink() }
            let isAnother = manifest.version != version
            take(manifest)
            if isAnother { hear(.changed(manifest)) }
        } catch {
            if !isClosed, !(error is NoLink), !PageLoadProblem.isCancellation(error) {
                hear(.failed(OwnComicOutcome(error)))
            }
            throw error
        }
    }

    private func take(_ manifest: OwnComicManifest) {
        links = OwnComicLinks(manifest, since: now())
        version = manifest.version
        answer += 1
    }
}
