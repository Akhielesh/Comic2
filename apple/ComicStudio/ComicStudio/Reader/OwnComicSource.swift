import Foundation
import Observation

/// One of the person's own comics while its reader is open: it asks the server for it, gives the reader its pictures and
/// takes in a version that is newer. `OwnComicFiles` keeps the links and decides when the server is asked again. Nothing
/// of it is written to this device, and nothing stays once it is closed.
@MainActor
@Observable
final class OwnComicSource {
    enum Ending { case signedOut, gone }

    let comic: OwnComic
    /// The newest version that can be read here, and what the server calls it.
    private(set) var book: PublishedBook?
    private(set) var version: String?
    /// The server takes reports about its pictures.
    private(set) var takesReports = false
    /// How often there were new links since it opened.
    private(set) var renewals = 0
    /// Why the comic cannot be read on, though it was open.
    private(set) var ending: Ending?
    private(set) var isClosed = false

    /// What the reader reads it through.
    @ObservationIgnored let content: PublicationContentSource
    @ObservationIgnored private let api: SignedInAPI
    @ObservationIgnored private let files: OwnComicFiles
    @ObservationIgnored private let news: AsyncStream<OwnComicFiles.News>.Continuation

    init(_ comic: OwnComic) {
        let api = AccountSession.shared.api
        let (stream, news) = AsyncStream.makeStream(of: OwnComicFiles.News.self)
        let permit = OwnReadingPermit()
        let files = OwnComicFiles(transport: AppTransport.shared, permit: permit) {
            try await api.ownComic(comic.id, of: comic.person, audio: $0, policy: .once)
        } hear: { news.yield($0) }
        self.comic = comic
        self.api = api
        self.files = files
        self.news = news
        content = PublicationContentSource(files: files, permit: permit)
        Task { [weak self] in
            // One after the other, so an older version never replaces a newer one.
            for await item in stream { await self?.heard(item) }
        }
    }

    deinit { news.finish() }

    /// Reads the comic for the first time. The book is there when it can be shown. With `audio` the recordings of that
    /// edition can be heard without another request.
    func open(_ policy: RequestPolicy, audio: String? = nil, sleep: QuietRetry.Sleep? = nil) async -> OwnComicOutcome {
        var outcome = OwnComicOutcome.webOnly
        do {
            if let manifest = try await api.ownComic(comic.id, of: comic.person, audio: audio, policy: policy,
                                                     sleep: sleep) {
                let read = await Self.read(manifest, for: comic)
                guard !isClosed else { return .failed }
                outcome = read.outcome
                if let book = read.book {
                    // By the name the reading will use.
                    await files.open(manifest, audio: EditionTag.match(audio, in: book.languages))
                    self.book = book
                    version = manifest.version
                    takesReports = manifest.takesReports
                    content.noticed(.asksForPage)
                }
            }
        } catch {
            guard !isClosed, !PageLoadProblem.isCancellation(error) else { return .failed }
            outcome = OwnComicOutcome(error)
        }
        OwnReaderMemory.shared.note(outcome, of: comic.id)
        if outcome == .signedOut { await AccountSession.shared.sessionMayHaveEnded() }
        return outcome
    }

    /// The reader has closed, or the comic is somebody else's now.
    func close() {
        guard !isClosed else { return }
        isClosed = true
        book = nil
        news.finish()
        Task { [files] in await files.close() }
    }

    private func heard(_ item: OwnComicFiles.News) async {
        switch item {
        case .changed(let manifest):
            let read = await Self.read(manifest, for: comic)
            guard !isClosed else { return }
            OwnReaderMemory.shared.note(read.outcome, of: comic.id)
            // One that only the web can show now, or that cannot be read, leaves the book that is open.
            guard let book = read.book else { return }
            self.book = book
            version = manifest.version
            takesReports = manifest.takesReports
        case .renewed:
            if !isClosed { renewals += 1 }
        case .failed(let outcome):
            guard !isClosed else { return }
            switch outcome.step(at: .renewal) {
            case .leave:
                ending = .signedOut
                await AccountSession.shared.sessionMayHaveEnded()
            case .sayGone:
                ending = .gone
            default:
                break
            }
        }
    }

    /// Looks through the whole comic, in every edition, so not on the main thread.
    private nonisolated static func read(_ manifest: OwnComicManifest,
                                         for comic: OwnComic) async -> (book: PublishedBook?, outcome: OwnComicOutcome) {
        await Task.detached(priority: .userInitiated) {
            if manifest.comic.webOnly { return (nil, .webOnly) }
            guard let book = try? PublishedBook(own: manifest, page: comic.page, language: comic.language) else {
                return (nil, .failed)
            }
            if book.needsWebReader { return (nil, .webOnly) }
            return (book, book.pages(in: book.selectedLanguage).isEmpty ? .empty : .readable)
        }.value
    }
}

extension PublicationContentSource {
    /// The person's own comic: its files come into memory only, and no picture is fetched further ahead than the pages the
    /// reader keeps ready.
    init(files: OwnComicFiles, permit: OwnReadingPermit) {
        let picture: @Sendable (URL) async throws -> Data = { address in
            guard let file = OwnComicFile(address: address) else { throw PublishedComicError.unavailable }
            do {
                return try await files.picture(file)
            } catch let missing as OwnComicFiles.NoLink {
                // Without a connection the page says that.
                if await ReadingConnection.now == .offline { throw URLError(.notConnectedToInternet) }
                throw missing
            }
        }
        loadBook = { _ in throw PublishedComicError.unavailable }
        loadArtwork = picture
        artworkHere = { _ in nil }
        loadGlimpse = picture
        loadAudio = { address in
            guard let file = OwnComicFile(address: address) else { throw PublishedComicError.unavailable }
            return try await files.recording(file)
        }
        keepAhead = { _ in }
        noticed = { notice in
            switch notice {
            case .asksForPage: permit.give()
            case .shows(let pictures): permit.show(Set(pictures.compactMap(OwnComicFile.init(address:))))
            case .hears(let edition, let recordings, let isMetered):
                permit.listen(to: OwnListening(edition: edition, files: recordings.compactMap(OwnComicFile.init(address:)),
                                               isMetered: isMetered))
                Task { await files.fetchAhead() }
            case .stopsListening:
                permit.listen(to: nil)
            case .isShortOfMemory:
                Task { await files.letGoOfRecordings() }
            }
        }
    }
}
