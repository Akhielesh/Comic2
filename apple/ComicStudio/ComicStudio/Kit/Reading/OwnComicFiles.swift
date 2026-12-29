import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Fetches the pictures and the recordings of the person's own comic while they read it, through links that last a few
/// minutes. Files come into memory only, straight from the storage and without the person's session.
///
/// The server is asked for new links only when a file needs one and the person has just done something for it, or
/// listens (`OwnReadingPermit`). Everybody who waits for new links waits for the same answer.
public actor OwnComicFiles {
    /// Asks the server for the comic again, once, with the recordings of an edition when one is named. Nil is an answer
    /// this version of the app does not know.
    public typealias Ask = @Sendable (_ audio: String?) async throws -> OwnComicManifest?

    public enum News: Sendable {
        /// The comic has changed since it was opened.
        case changed(OwnComicManifest)
        /// There are new links: what could not come with the old ones can be asked for again.
        case renewed
        /// The server was asked, and did not give the comic.
        case failed(OwnComicOutcome)
    }

    /// There is no link for the file now. Only the page it belongs to goes without.
    public struct NoLink: Error, Equatable {
        public init() {}
    }

    public static let largestPicture = 32 * 1024 * 1024
    public static let largestRecording = 16 * 1024 * 1024
    /// How long the recordings do without new links after they could not be had. The device's voice reads meanwhile.
    public static let rest = Duration.seconds(60)
    private static let atOnce = 3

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

    private var shelf = OwnRecordingShelf()
    private var loads: [OwnComicFile: Task<Data, any Error>] = [:]
    /// Those of them that nobody waits for yet.
    private var loadsAhead: Set<OwnComicFile> = []
    /// What could not be had with the links there are.
    private var unusable: Set<OwnComicFile> = []
    private var isFilling = false
    private var isShortOfMemory = false
    private var restingSince: ContinuousClock.Instant?

    public init(transport: any HTTPTransport, permit: OwnReadingPermit,
                now: @escaping @Sendable () -> ContinuousClock.Instant = { ContinuousClock.now },
                ask: @escaping Ask, hear: @escaping @Sendable (News) -> Void) {
        self.transport = transport
        self.permit = permit
        self.now = now
        self.ask = ask
        self.hear = hear
    }

    /// The comic as it was opened, with the recordings of an edition when they were asked for.
    public func open(_ manifest: OwnComicManifest, audio: String? = nil) {
        guard !isClosed else { return }
        take(manifest, audio: audio)
    }

    /// The reader has closed, or the comic is somebody else's now. Nothing of it stays, and nothing more comes.
    public func close() {
        isClosed = true
        renewal?.cancel()
        renewal = nil
        links = nil
        version = nil
        loads.values.forEach { $0.cancel() }
        loads = [:]
        shelf = OwnRecordingShelf()
    }

    public func picture(_ file: OwnComicFile) async throws -> Data {
        let permit = permit
        let data = try await fetch(file) { permit.take(for: file) }
        guard data.count <= Self.largestPicture else { throw URLError(.dataLengthExceedsMaximum) }
        return data
    }

    // MARK: Recordings

    /// The recording of a line that is due or comes next.
    public func recording(_ file: OwnComicFile) async throws -> Data {
        if let recording = shelf.recording(file) { return recording }
        return try await load(file).value
    }

    /// Fetches ahead for the reading that is on. Called as it moves on from line to line.
    public func fetchAhead() {
        guard !isClosed, let listening = permit.listening else {
            isFilling = false
            return
        }
        guard isFilling || shelf.runsLow(for: listening, isShort: isShortOfMemory) else { return }
        isFilling = true
        while loadsAhead.count < Self.atOnce,
              let file = shelf.next(for: listening, isShort: isShortOfMemory, except: {
                  loadsAhead.contains($0) || loads[$0] != nil || unusable.contains($0)
              }) {
            loadsAhead.insert(file)
            Task { await bringAhead(file) }
        }
        if loadsAhead.isEmpty { isFilling = false }
    }

    /// The device is short of memory: only the line under way and the next one stay, and from now on it keeps to a few.
    public func letGoOfRecordings() {
        isShortOfMemory = true
        isFilling = false
        shelf.keepOnly(permit.listening?.files.prefix(2) ?? [])
    }

    private func bringAhead(_ file: OwnComicFile) async {
        do {
            _ = try await load(file).value
        } catch is NoLink {
            unusable.insert(file)
        } catch {
            // It is tried again when the next line begins.
            isFilling = false
        }
        loadsAhead.remove(file)
        if isFilling { fetchAhead() }
    }

    private func load(_ file: OwnComicFile) -> Task<Data, any Error> {
        if let load = loads[file] { return load }
        // Its own task: a line that is skipped does not end what the reading may still need.
        let load = Task {
            defer { loads[file] = nil }
            let recording = try await fetch(file) { mayAskForRecording(file) }
            guard !isClosed else { throw CancellationError() }
            guard recording.count <= Self.largestRecording, recording.starts(with: "RIFF".utf8),
                  recording.dropFirst(8).starts(with: "WAVE".utf8) else { throw NoLink() }
            if !shelf.keep(recording, as: file, for: permit.listening) { isFilling = false }
            return recording
        }
        loads[file] = load
        return load
    }

    /// Once when the links are old, came without this edition's recordings, or this one was refused.
    private func mayAskForRecording(_ file: OwnComicFile) -> Bool {
        guard let listening = permit.listening else { return false }
        if let restingSince, restingSince.duration(to: now()) < Self.rest { return false }
        guard let links, links.isFresh(at: now()) else { return true }
        return links.audio != listening.edition || links.hasRefused(file)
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
                    if hasNewLinks, file.isRecording { restingSince = now() }
                } else if !hasNewLinks {
                    hasNewLinks = true
                    continue
                }
            }
            // A link that is refused again is not asked for again.
            guard !hasNewLinks else { throw NoLink() }
            guard renewal != nil || mayAsk() else { throw NoLink() }
            try await renewed()
            // A request that was under way already may have been for the pictures only.
            hasNewLinks = !file.isRecording || links?.audio == permit.listening?.edition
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
            let audio = permit.listening?.edition
            let manifest = try await ask(audio)
            guard !isClosed else { throw CancellationError() }
            guard let manifest else { throw NoLink() }
            let isAnother = manifest.version != version
            take(manifest, audio: audio)
            if isAnother { hear(.changed(manifest)) }
            hear(.renewed)
        } catch {
            restingSince = now()
            if !isClosed, !(error is NoLink), !PageLoadProblem.isCancellation(error) {
                hear(.failed(OwnComicOutcome(error)))
            }
            throw error
        }
    }

    private func take(_ manifest: OwnComicManifest, audio: String?) {
        links = OwnComicLinks(manifest, audio: audio, since: now())
        version = manifest.version
        answer += 1
        unusable = []
        restingSince = nil
    }
}
