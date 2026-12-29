import SwiftUI

/// Why a read of the public catalog has nothing new to show.
enum LibraryTrouble: Error, Sendable {
    /// This device has no connection.
    case offline
    /// The catalog did not answer.
    case unavailable

    init(_ error: Error) {
        switch (error as? URLError)?.code {
        case .notConnectedToInternet?, .dataNotAllowed?, .internationalRoamingOff?: self = .offline
        default: self = .unavailable
        }
    }
}

/// The Library's comics, shared by the Library, a comic's page and Search in every window. It starts from the copy kept
/// on the device (or, the first time, from the Studio Originals the app brings along), so there is something to show
/// before the network answers. A failed read never takes a comic off a shelf.
@MainActor
@Observable
final class LibraryStore {
    static let shared = LibraryStore()

    /// Everything the catalog answered and every comic read here, the hidden ones too.
    private var whole: LibraryCatalog
    private var readingLog: ReadingLog
    private(set) var recent: RecentSearches
    private(set) var originalsTrouble: LibraryTrouble?
    private(set) var membersTrouble: LibraryTrouble?
    private(set) var laterPageTrouble: LibraryTrouble?
    /// Whether the catalog has been asked, and has answered or failed, since the app started.
    private(set) var hasAnswered = false
    private(set) var isLoadingMore = false
    /// Goes up each time the catalog answers or the connection returns; the covers on screen that could not load try
    /// again then.
    private(set) var coverRound = 0
    /// Goes up when places were forgotten. A finished comic has only its record, so `reading` stays the same then.
    private(set) var forgottenRound = 0
    /// Comics a title search found that the loaded pages do not hold.
    private var found: [LibraryComic] = []
    /// What a comic's own page learned, by slug.
    private(set) var details: [String: ComicDetails] = [:]

    @ObservationIgnored private let files: LibraryFiles
    @ObservationIgnored private var refreshing: Task<Void, Never>?

    private init() {
        let files = LibraryFiles()
        self.files = files
        let kept = files.data(.catalog).flatMap(LibraryCatalog.init(kept:))
        whole = kept ?? LibraryCatalog(originals: Self.firstLaunchComics)
        readingLog = files.read(.reading, as: ReadingLog.self) ?? ReadingLog()
        recent = files.read(.searches, as: RecentSearches.self) ?? RecentSearches()
        noteReading()
    }

    private static var firstLaunchComics: [LibraryComic] {
        #if DEBUG && targetEnvironment(simulator)
        // A UI test's Library is its scenario and nothing else.
        if DebugLaunchRoute.isUITestLaunch { return [] }
        #endif
        return StudioOriginals.firstLaunch
    }

    // MARK: What is shown

    private var hidden: Set<String> { HiddenComicsStore.shared.ids }

    /// The catalog for the shelves, without the comics the person hid.
    var catalog: LibraryCatalog { whole.without(hidden) }

    /// Where the person is in what they read, without the hidden comics on Continue reading.
    var reading: ReadingLog { readingLog.without(hidden) }

    /// Everything Search looks through on the device.
    var searchable: [LibraryComic] {
        let hidden = hidden
        return catalog.comics + (hidden.isEmpty ? found : found.filter { !hidden.contains($0.id) })
    }

    /// There are comics, and the person hid every one of them.
    var hidesEverything: Bool { catalog.isEmpty && !whole.isEmpty }

    // MARK: The catalog

    /// The network is known to be away and there are comics to show meanwhile.
    var showsKeptCopyOffline: Bool {
        !whole.isEmpty && (originalsTrouble == .offline || membersTrouble == .offline)
    }

    /// On appearing and on coming back to the app: once after launch, then only when the catalog is ten minutes old.
    func refreshIfNeeded() {
        guard refreshing == nil, !hasAnswered || whole.isStale(now: Date()) else { return }
        Task { await refresh(keepingLaterPages: hasAnswered) }
    }

    /// The connection is back: what failed without it is read once more, and the covers on screen that are missing try
    /// again.
    func connectionReturned() {
        // Nothing has been asked for yet; the first screen that shows comics asks.
        guard hasAnswered else { return }
        coverRound += 1
        let hasTrouble = originalsTrouble != nil || membersTrouble != nil
        switch whole.catchUp(hasTrouble: hasTrouble, hasLaterPageTrouble: laterPageTrouble != nil, now: Date()) {
        case .nothing: break
        case .laterPage: Task { await loadMore() }
        case .everything: Task { await refresh(keepingLaterPages: true) }
        }
    }

    /// Reads the catalog again. The read is the store's own, so it finishes even when the view that asked goes away.
    func refresh(keepingLaterPages: Bool = false) async {
        if let refreshing { return await refreshing.value }
        let task = Task { await load(keepingLaterPages: keepingLaterPages) }
        refreshing = task
        await task.value
        refreshing = nil
    }

    private func load(keepingLaterPages: Bool) async {
        async let originals = Self.answer { try await PublicCatalog.originals(transport: AppTransport.shared) }
        async let members = Self.answer { try await PublicCatalog.members(offset: 0, transport: AppTransport.shared) }
        async let series = Self.answer { try await PublicCatalog.series(transport: AppTransport.shared) }

        var isWhole = true
        switch await originals {
        case .success(let comics):
            whole.originals = comics
            originalsTrouble = nil
        case .failure(let trouble):
            originalsTrouble = trouble
        }
        switch await members {
        case .success(let first):
            if let page = keepingLaterPages ? await withLaterPages(first) : first {
                whole.replaceMembers(page.books, nextOffset: page.nextOffset)
            } else {
                whole.replaceFirstPage(first.books, nextOffset: first.nextOffset)
                isWhole = false
            }
            membersTrouble = nil
            laterPageTrouble = nil
        case .failure(let trouble):
            membersTrouble = trouble
        }
        // Without the series, their comics still show on the other shelves, so there is nothing to say.
        if case .success(let sets) = await series { whole.series = sets }

        hasAnswered = true
        if originalsTrouble == nil || membersTrouble == nil { coverRound += 1 }
        if originalsTrouble == nil && membersTrouble == nil && isWhole { whole.refreshedAt = Date() }
        if let copy = whole.keptCopy() { files.write(data: copy, as: .catalog) }
        if membersTrouble == nil { await confirmReading() }
    }

    /// `first` and the pages after it that were loaded before, read again. Nil when one of them does not answer.
    private func withLaterPages(_ first: PublicCatalog.MemberPage) async -> PublicCatalog.MemberPage? {
        var page = first
        while let offset = page.nextOffset, offset < whole.reach {
            guard case .success(let next) = await Self.answer({
                try await PublicCatalog.members(offset: offset, transport: AppTransport.shared)
            }) else { return nil }
            page = PublicCatalog.MemberPage(books: page.books + next.books, nextOffset: next.nextOffset)
        }
        return page
    }

    /// The next page. While a refresh runs it waits for it, as the refresh may move where that page starts.
    func loadMore() async {
        guard !isLoadingMore, whole.nextOffset != nil else { return }
        isLoadingMore = true
        defer { isLoadingMore = false }
        if let refreshing { await refreshing.value }
        guard let offset = whole.nextOffset else { return }
        switch await Self.answer({ try await PublicCatalog.members(offset: offset, transport: AppTransport.shared) }) {
        case .success(let page):
            // A refresh meanwhile started the list again.
            guard whole.nextOffset == offset else { return }
            whole.appendPage(page.books, nextOffset: page.nextOffset)
            laterPageTrouble = nil
        case .failure(let trouble):
            laterPageTrouble = trouble
        }
    }

    /// A read, tried once more after a moment when the connection dropped.
    nonisolated private static func answer<Value: Sendable>(
        _ read: @Sendable () async throws -> Value
    ) async -> Result<Value, LibraryTrouble> {
        do {
            return .success(try await read())
        } catch {
            guard case .transient = RequestOutcome.classify(error), LibraryTrouble(error) != .offline,
                  (try? await QuietRetry.taskSleep(QuietRetry.delays[0])) != nil else {
                return .failure(LibraryTrouble(error))
            }
            do {
                return .success(try await read())
            } catch {
                return .failure(LibraryTrouble(error))
            }
        }
    }

    // MARK: One comic

    func comic(_ id: String) -> LibraryComic? {
        whole.comic(id) ?? found.first { $0.id == id } ?? readingLog.cards.first { $0.id == id }
    }

    func keep(_ details: ComicDetails, for id: String) {
        self.details[id] = details
    }

    // MARK: Reading

    /// Takes the reader's saved pages: on appearing, on coming back to the app and when the reader closes.
    func noteReading() {
        var next = readingLog
        next.note(Self.bookmarks(), now: Date())
        keep(next)
    }

    /// Asks whether the comics that Continue reading shows from their kept cards alone are still listed. A comic that
    /// is not leaves nothing behind, as in the reader.
    private func confirmReading() async {
        let asked = readingLog.unconfirmed(in: whole, now: Date())
        guard !asked.isEmpty, case .success(let listed) = await Self.answer({
            try await PublicCatalog.members(slugs: asked, transport: AppTransport.shared)
        }) else { return }
        var next = readingLog
        for slug in next.confirm(asked, listed: listed) { ReadingPlaceStore().forget(slug) }
        keep(next)
    }

    private func keep(_ next: ReadingLog) {
        guard next != readingLog else { return }
        readingLog = next
        files.write(next, as: .reading)
    }

    /// The comic's own page was told that the comic is gone or refused.
    func forgetPlace(in id: String) {
        ReadingPlaceStore().forget(id)
        noteReading()
        forgottenRound += 1
    }

    /// Clear reading history (Account, Reading): every place on this device, the hidden comics' too, and the cards kept
    /// with them.
    func forgetReading() {
        ReadingHistory().clear()
        keep(ReadingLog())
        forgottenRound += 1
    }

    /// Every comic this device keeps a place in or a finished record of, for finding it again from outside the app.
    nonisolated static var readHere: Set<String> {
        #if DEBUG && targetEnvironment(simulator)
        if DebugLaunchRoute.isUITestLaunch { return [] }
        #endif
        return ReadingHistory().slugs
    }

    func opened(_ comic: LibraryComic) {
        var next = readingLog
        next.opened(comic, now: Date())
        keep(next)
    }

    private static func bookmarks() -> [String: Int] {
        #if DEBUG && targetEnvironment(simulator)
        // COMIC_UI_TEST_READING names a UI test's saved pages ({"<slug>": 4}); without it nothing has been read.
        if DebugLaunchRoute.isUITestLaunch {
            let pages = ProcessInfo.processInfo.environment["COMIC_UI_TEST_READING"]
                .flatMap { try? JSONDecoder().decode([String: Int].self, from: Data($0.utf8)) }
            return pages ?? [:]
        }
        #endif
        return ReadingLog.bookmarks(in: UserDefaults.standard.dictionaryRepresentation())
    }

    // MARK: Search

    /// Asks the catalog for titles beyond the comics already here. Nil when it answered (or the person typed on).
    func findTitles(_ title: String) async -> LibraryTrouble? {
        let answer = await Self.answer {
            try await PublicCatalog.members(titled: title, transport: AppTransport.shared)
        }
        guard !Task.isCancelled else { return nil }
        switch answer {
        case .success(let page):
            found = LibrarySearch.found(found, after: page.books, for: title, isWhole: page.nextOffset == nil,
                                        beyond: whole.comics)
            return nil
        case .failure(let trouble):
            return trouble
        }
    }

    func remember(search query: String) {
        changeRecent { $0.add(query) }
    }

    func forget(search query: String) {
        changeRecent { $0.remove(query) }
    }

    func forgetSearches() {
        changeRecent { $0.clear() }
    }

    private func changeRecent(_ change: (inout RecentSearches) -> Void) {
        var next = recent
        change(&next)
        guard next != recent else { return }
        recent = next
        files.write(next, as: .searches)
    }
}

/// What only the published comic itself says: its languages and whether it can be read aloud.
struct ComicDetails: Equatable, Sendable {
    let title: String
    let summary: String
    let rating: String?
    let pages: Int
    /// The editions' names, in English as everywhere in the app, the author's own language first.
    let languages: [String]
    let readsAloud: Bool
    let readsRightToLeft: Bool

    static func load(_ link: PublishedComicLink) async throws -> ComicDetails {
        #if DEBUG && targetEnvironment(simulator)
        let content = PublicationContentSource.simulatorSource
        #else
        let content = PublicationContentSource.live
        #endif
        let book = try await content.loadBook(link)
        let english = Locale(identifier: "en")
        return ComicDetails(
            title: book.preview.title, summary: book.preview.synopsis, rating: book.preview.rating,
            pages: book.preview.pageCount,
            languages: book.languages.map { english.localizedString(forIdentifier: $0) ?? $0 },
            readsAloud: book.pages(in: book.selectedLanguage).contains { !$0.isWithheld && !$0.narrationLines.isEmpty },
            readsRightToLeft: book.isRightToLeft
        )
    }
}
