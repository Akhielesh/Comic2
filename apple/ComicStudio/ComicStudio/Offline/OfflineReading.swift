import Foundation

/// Reads a published comic with what this device keeps of it. Online the server is asked every time, and its answer
/// decides whether the copy stays (`OfflineVerdict`); without an answer the copy is read. A page comes from the copy
/// when it is there, and what the reader downloads is kept.
struct OfflineReading: Sendable {
    let network: PublicationNetwork

    /// With a copy at hand the server gets this long before the copy opens. Its answer still counts when it comes
    /// later.
    private static let patience: Double = 4

    /// What the reader waits for goes before what is fetched ahead of it, in every window.
    private static let line = ReaderComesFirst()

    /// An answer whose meaning for the copy has been carried out.
    private struct Settled: Sendable {
        let book: Result<PublishedBook, any Error>
        let keepsCopy: Bool
    }

    func book(_ link: PublishedComicLink) async throws -> PublishedBook {
        let access = await OfflineLibrary.shared.access()
        let kept = await keptBook(link, access)
        // Also with no network: the device may be back online a moment before it says so.
        let check = Task { await ask(link, access) }
        if let kept, access.isOffline { return kept }
        guard let kept else { return try await check.value.book.get() }
        guard let settled = await FirstAnswer<Settled?>.value(of: check, within: Self.patience) else { return kept }
        if settled.keepsCopy, case .failure = settled.book { return kept }
        return try settled.book.get()
    }

    /// Goes on when nobody waits for the answer any more, so a comic that was withdrawn is still removed.
    private func ask(_ link: PublishedComicLink, _ access: OfflineAccess) async -> Settled {
        let answer = await network.answer(link)
        let removed = await OfflineLibrary.shared.settle(answer, for: link.slug, access)
        // A comic that is to come out again loses its copy too, but its reader says when it comes.
        return Settled(book: removed ? .failure(answer.instead ?? PublishedComicError.inactive) : answer.book,
                       keepsCopy: answer.verdict.keepsCopy)
    }

    private func keptBook(_ link: PublishedComicLink, _ access: OfflineAccess) async -> PublishedBook? {
        guard !link.isEmbed, let data = await access.store.publication(of: link.slug, for: access.owner) else {
            return nil
        }
        return try? PublishedBook(data: data, for: link)
    }

    func artwork(_ url: URL) async throws -> Data {
        let access = await OfflineLibrary.shared.access()
        if let kept = await access.store.data(at: url, isReading: true, for: access.owner) { return kept }
        // The comic's own page may have it, or be fetching it.
        let held = await HeldComics.shared.pictureOnItsWay(at: url)
        let data: Data
        if let held { data = held } else { data = try await Self.line.now { try await network.artwork(url) } }
        // The reader gets its page now; it does not wait for the copy to be written.
        Task(priority: .utility) { await access.store.keep(data, at: url, for: access.owner) }
        return data
    }

    /// A page's file when it is on this device, kept or just read by the comic's own page. Nothing is downloaded.
    func artworkHere(_ url: URL) async -> Data? {
        let access = await OfflineLibrary.shared.access()
        if let kept = await access.store.data(at: url, isReading: true, for: access.owner) { return kept }
        guard let held = await HeldComics.shared.picture(at: url) else { return nil }
        Task(priority: .utility) { await access.store.keep(held, at: url, for: access.owner) }
        return held
    }

    /// A page as the comic's own page shows it before anybody reads, or a smaller copy of one. It may be held for a
    /// moment and is not kept: what was only looked at takes no room on the device, and does not count as saved.
    func glimpse(_ url: URL) async throws -> Data {
        if let held = await HeldComics.shared.pictureOnItsWay(at: url) { return held }
        // A kept comic has its pages' own files, which are as good as their smaller copies.
        let own = OfflineFile.fullSize(of: url)
        if let held = await HeldComics.shared.picture(at: own) { return held }
        let access = await OfflineLibrary.shared.access()
        if let kept = await access.store.data(at: own, isReading: false, for: access.owner) { return kept }
        return try await HeldComics.shared.fetch(url) { try await Self.line.now { try await network.artwork(url) } }
    }

    /// Recordings are kept with a comic the person asked for, not by listening.
    func audio(_ url: URL) async throws -> Data {
        let access = await OfflineLibrary.shared.access()
        if let kept = await access.store.data(at: url, isReading: true, for: access.owner) { return kept }
        return try await Self.line.now { try await network.audio(url) }
    }

    /// Pages of the comic that is open, one after the other, until the work says that there is no other or the reader
    /// ends it (`ReaderKeepsAhead`).
    func keepAhead(_ work: ReaderAheadWork) async {
        let access = await OfflineLibrary.shared.access()
        while let url = await work.next(), !Task.isCancelled {
            let outcome = await fetchAhead(url, access)
            guard !Task.isCancelled else { return }
            await work.ended(url, outcome)
        }
    }

    private func fetchAhead(_ url: URL, _ access: OfflineAccess) async -> FilesAhead.Outcome {
        switch await access.store.ahead(url, for: access.owner) {
        case .here: return .here
        case .full: return .full
        case .unknown: return .notNow
        case .missing: break
        }
        let network = network
        do {
            let file = try await Self.line.later { try await (network.artworkAhead ?? network.artwork)(url) }
            guard let file else { return .gaveWay }
            switch await access.store.keepAhead(file, at: url, for: access.owner) {
            case .kept: return .here
            case .unusable: return .failed
            case .noRoom: return .full
            case .dropped: return .notNow
            }
        } catch {
            if PageLoadProblem(error) == .offline { return .notNow }
            return error is URLError ? .unanswered : .failed
        }
    }

    /// A kept comic's cover, for the Library, which asks for a smaller copy than the one the reader shows.
    static func keptPicture(at url: URL) async -> Data? {
        let access = await OfflineLibrary.shared.access()
        return await access.store.data(at: OfflineFile.fullSize(of: url), isReading: false, for: access.owner)
    }
}
