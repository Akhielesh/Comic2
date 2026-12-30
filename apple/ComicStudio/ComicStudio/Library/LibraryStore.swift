import SwiftUI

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
    /// The log with the places from the person's account in it, while they sync them.
    private var everyPlace = ReadingLog()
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
    private var daily: DailyOriginal
    /// The comics read to their end, here or on the person's other devices, and not started again since. It is worked
    /// out when a place changes, so a cover's mark, a comic's page and a menu only look it up here.
    private(set) var read: Set<String> = []
    /// When they were: what Continue reading offers next goes by it (`NextIssue`).
    private(set) var finishedAt: [String: Date] = [:]

    @ObservationIgnored private let files: LibraryFiles
    @ObservationIgnored private var refreshing: Task<Void, Never>?

    private init() {
        let files = LibraryFiles()
        self.files = files
        let kept = files.data(.catalog).flatMap(LibraryCatalog.init(kept:))
        whole = kept ?? LibraryCatalog(originals: Self.firstLaunchComics)
        readingLog = files.read(.reading, as: ReadingLog.self) ?? ReadingLog()
        recent = files.read(.searches, as: RecentSearches.self) ?? RecentSearches()
        daily = files.read(.daily, as: DailyOriginal.self) ?? DailyOriginal(today: Self.firstDay)
        ReadingPlaceStore().takeTimes(from: readingLog)
        #if DEBUG && targetEnvironment(simulator)
        for slug in Self.uiTestReads { ReadingPlaceStore().forget(slug) }
        #endif
        noteReading()
        chooseFeatured()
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

    /// Where the person is in what they read, here or on another device, without the hidden comics on Continue reading.
    var reading: ReadingLog { everyPlace.without(hidden) }

    /// What this device can open without a connection, without the hidden comics.
    var keptOffline: [OfflineCopy] { OfflineLibrary.shared.shelf.readable(without: hidden) }

    /// Everything Search looks through on the device.
    var searchable: [LibraryComic] {
        let hidden = hidden
        return catalog.comics + (hidden.isEmpty ? found : found.filter { !hidden.contains($0.id) })
    }

    /// There are comics, and the person hid every one of them.
    var hidesEverything: Bool { catalog.isEmpty && !whole.isEmpty }

    // MARK: The comic the Library opens with

    /// Today's Original. It was chosen when the Library came on screen and stays while it is there, unless it is hidden,
    /// withdrawn or not what the filter shows.
    var featured: LibraryComic? {
        let catalog = catalog
        let filter = LibraryFilterStore.shared.filter
        if let id = daily.comic, let comic = catalog.comic(id), filter.includes(comic) { return comic }
        return LibraryShelves.featured(in: catalog, reading: reading, finished: read, filter: filter,
                                       day: daily.number, now: Date())
    }

    /// The Library comes on screen: another day has another Original, and so has one the person has started meanwhile.
    func chooseFeatured() {
        var next = daily
        next.choose(in: catalog, reading: reading, finished: read, filter: LibraryFilterStore.shared.filter,
                    today: Self.today, now: Date())
        guard next != daily else { return }
        daily = next
        files.write(next, as: .daily)
    }

    private static var today: Int {
        #if DEBUG && targetEnvironment(simulator)
        // COMIC_UI_TEST_DAY is the day of a UI test, counted from the first one: 0 opens with the first Original.
        if DebugLaunchRoute.isUITestLaunch {
            return ProcessInfo.processInfo.environment["COMIC_UI_TEST_DAY"].flatMap(Int.init) ?? 0
        }
        #endif
        return DailyOriginal.day(of: Date())
    }

    private static var firstDay: Int {
        #if DEBUG && targetEnvironment(simulator)
        if DebugLaunchRoute.isUITestLaunch { return 0 }
        #endif
        return today
    }

    // MARK: The catalog

    /// The network is known to be away and there are comics to show meanwhile.
    var showsKeptCopyOffline: Bool {
        !whole.isEmpty && (originalsTrouble == .offline || membersTrouble == .offline)
    }

    /// On appearing and on coming back to the app: once after launch, then only when the catalog is ten minutes old, or
    /// to make good a read that failed meanwhile.
    func refreshIfNeeded() {
        guard refreshing == nil else { return }
        if hasAnswered { catchUp() } else { Task { await refresh() } }
    }

    /// The connection is back: what failed without it is read once more, and the covers on screen that are missing try
    /// again.
    func connectionReturned() {
        ReadingSyncStore.shared.comeBack()
        // Nothing has been asked for yet; the first screen that shows comics asks.
        guard hasAnswered || refreshing != nil else { return }
        coverRound += 1
        Task {
            // A read under way may have given up offline a moment ago, or may still make it by itself.
            if let refreshing { await refreshing.value }
            catchUp()
        }
    }

    private func catchUp() {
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
        let task = Task {
            await load(keepingLaterPages: keepingLaterPages)
            // Before anyone who waits for this read goes on: what they ask for next is a new one.
            refreshing = nil
        }
        refreshing = task
        await task.value
    }

    private func load(keepingLaterPages: Bool) async {
        // The connection is back: what was offline is only late now, while the server wakes.
        if !whole.isEmpty && !NetworkStatus.shared.isOffline {
            if originalsTrouble == .offline { originalsTrouble = nil }
            if membersTrouble == .offline { membersTrouble = nil }
        }
        // Whom the person has blocked may have changed on another device.
        BlockedCreatorsStore.shared.refresh()
        // Comics show as they arrive: an answer that is slow, or asked for again, holds none of the others back. What
        // failed is said once every read has ended, so that Try again starts a new one.
        async let originals = loadOriginals()
        async let members = loadMembers(keepingLaterPages: keepingLaterPages)
        async let series = loadSeries()
        let (originalsFailure, membersAnswer, hasSeries) = await (originals, members, series)

        if let originalsFailure { originalsTrouble = originalsFailure }
        var isWhole = false
        switch membersAnswer {
        case .success(let hasEveryPage): isWhole = hasEveryPage
        case .failure(let trouble): membersTrouble = trouble
        }
        hasAnswered = true
        if originalsTrouble == nil || membersTrouble == nil { coverRound += 1 }
        if originalsTrouble == nil && membersTrouble == nil && isWhole { whole.refreshedAt = Date() }
        if let copy = whole.keptCopy() { files.write(data: copy, as: .catalog) }
        // A place an earlier version kept is measured by the catalog's page count.
        takeAccountPlaces()
        guard membersTrouble == nil else { return }
        let before = whole
        await confirmReading()
        if hasSeries { await loadOlderIssues() }
        guard whole != before else { return }
        if let copy = whole.keptCopy() { files.write(data: copy, as: .catalog) }
        takeAccountPlaces()
    }

    private func loadOriginals() async -> LibraryTrouble? {
        switch await Self.answer({ try await PublicCatalog.originals(transport: AppTransport.shared) }) {
        case .success(let comics):
            whole.originals = comics
            originalsTrouble = nil
            return nil
        case .failure(let trouble):
            return trouble
        }
    }

    /// Whether every page that was there was read again, or only the first.
    private func loadMembers(keepingLaterPages: Bool) async -> Result<Bool, LibraryTrouble> {
        switch await Self.answer({ try await PublicCatalog.members(offset: 0, transport: AppTransport.shared) }) {
        case .success(let first):
            let page = keepingLaterPages ? await withLaterPages(first) : first
            if let page {
                whole.replaceMembers(page.books, nextOffset: page.nextOffset)
            } else {
                whole.replaceFirstPage(first.books, nextOffset: first.nextOffset)
            }
            membersTrouble = nil
            laterPageTrouble = nil
            return .success(page != nil)
        case .failure(let trouble):
            return .failure(trouble)
        }
    }

    /// Without the series, their comics still show on the other shelves, so there is nothing to say.
    private func loadSeries() async -> Bool {
        guard case .success(let sets) = await Self.answer({
            try await PublicCatalog.series(transport: AppTransport.shared)
        }) else { return false }
        whole.series = sets
        return true
    }

    /// The issues of the series that are older than the comics read above, asked for by address once in a refresh.
    /// Nobody asked for them, so Low Data Mode does without, and a request that fails is not tried again: the refresh is
    /// not over before this is. What does not answer now stays as it was: the shelf shows the issues there are, and
    /// there is nothing to say.
    private func loadOlderIssues() async {
        // Also when nothing is asked for: the series may have changed.
        take([], asked: [])
        guard ![.lowData, .offline].contains(ReadingConnection.now) else { return }
        for asked in LibraryCatalog.requests(for: whole.missingIssues()) {
            guard let listed = try? await PublicCatalog.members(slugs: asked, transport: AppTransport.shared) else { break }
            take(listed, asked: asked)
        }
    }

    private func take(_ issues: [LibraryComic], asked: [String]) {
        var next = whole
        next.takeIssues(issues, asked: asked)
        if next != whole { whole = next }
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

    /// A read, asked again quietly while the server wakes or the connection comes and goes (R18). Only a device known
    /// to have no connection is not waited for: its return asks again (`connectionReturned`). The first moment after
    /// the app comes back can look the same, so the error alone is not believed.
    nonisolated private static func answer<Value: Sendable>(
        _ read: @Sendable () async throws -> Value
    ) async -> Result<Value, LibraryTrouble> {
        do {
            return .success(try await QuietRetry.run(policy: .safe) {
                do {
                    return try await read()
                } catch {
                    if LibraryTrouble(error) == .offline, await NetworkStatus.shared.isOffline {
                        throw LibraryTrouble.offline
                    }
                    throw error
                }
            })
        } catch {
            return .failure(LibraryTrouble(error))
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

    /// Whether this device keeps a place of its own in the comic. The account's place knows no edition, so a comic read
    /// only elsewhere still asks which one.
    func keepsPlace(in id: String) -> Bool {
        readingLog.places.contains { $0.comic == id }
    }

    /// Puts this device's places, what the reader wrote down of them and the account's places together: whenever one of
    /// them has changed, or the account's are gone with the person.
    func takeAccountPlaces() {
        let account = ReadingSyncStore.shared.places
        let records = Self.records()
        let next = readingLog.with(account) { records[$0] }
        if next != everyPlace { everyPlace = next }
        let nextRead = next.read(account: account, records: records) { comic($0) }
        if nextRead != read { read = nextRead }
        let finishes = NextIssue.finishes(account: account, records: records)
        if finishes != finishedAt { finishedAt = finishes }
    }

    /// Remove from Continue reading. The comic's place stays, and reading on brings it back; what a series goes on with
    /// is offered again once an issue of it is finished later.
    func removeFromContinueReading(_ id: String) {
        var next = readingLog
        next.remove(id, now: Date())
        keep(next)
    }

    func putBackOnContinueReading(_ id: String) {
        var next = readingLog
        next.putBack(id)
        keep(next)
    }

    /// Asks whether the comics that Continue reading shows from their kept cards alone are still listed. A comic that
    /// is not leaves nothing behind, as in the reader. Asked once: nobody waits for it, and the next refresh asks
    /// again.
    private func confirmReading() async {
        let asked = everyPlace.unconfirmed(in: whole, now: Date())
        guard !asked.isEmpty,
              let listed = try? await PublicCatalog.members(slugs: asked, transport: AppTransport.shared) else { return }
        // One of them may stand on its series' shelf too.
        take(listed, asked: asked)
        // A comic may be open in another window meanwhile.
        noteReading()
        var next = readingLog
        let gone = next.confirm(asked, listed: listed)
        for slug in gone { ReadingPlaceStore().forget(slug) }
        keep(next)
        for slug in gone { ReadingSyncStore.shared.forget(slug) }
    }

    private func keep(_ next: ReadingLog) {
        // The reader may have moved on in a comic without a change here, as when it was finished.
        defer { takeAccountPlaces() }
        guard next != readingLog else { return }
        readingLog = next
        files.write(next, as: .reading)
    }

    /// The comic is gone or refused, or shows only to people with its link: nothing of it stays here.
    func forgetPlace(in id: String) {
        details[id] = nil
        HeldComics.shared.forget(id)
        ReadingPlaceStore().forget(id)
        ReadingSyncStore.shared.forget(id)
        putBackOnContinueReading(id)
        noteReading()
        forgottenRound += 1
    }

    /// Whether there is anything for `forgetReading` to forget.
    var keepsReading: Bool {
        !ReadingHistory().isEmpty || !readingLog.places.isEmpty || !readingLog.cards.isEmpty
            || !readingLog.removed.isEmpty
    }

    /// Clear reading history (Account, Reading): every place on this device, the hidden comics' too, and the cards kept
    /// with them. What the account has is cleared there.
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

    /// Look inside opens the reader on one page: that is not reading on.
    func looked(at comic: LibraryComic) {
        var next = readingLog
        next.looked(at: comic)
        keep(next)
    }

    /// The pages the reader keeps.
    private static func bookmarks() -> [String: Int] {
        let kept = ReadingLog.bookmarks(in: UserDefaults.standard.dictionaryRepresentation())
        #if DEBUG && targetEnvironment(simulator)
        // COMIC_UI_TEST_READING names a UI test's saved pages ({"<slug>": 4}); without it nothing has been read.
        if DebugLaunchRoute.isUITestLaunch {
            let pages = ProcessInfo.processInfo.environment["COMIC_UI_TEST_READING"]
                .flatMap { try? JSONDecoder().decode([String: Int].self, from: Data($0.utf8)) }
            return (pages ?? [:]).merging(kept.filter { uiTestReads.contains($0.key) }) { $1 }
        }
        #endif
        return kept
    }

    /// What the reader wrote down of each comic.
    private static func records() -> [String: ReadingRecord] {
        let places = ReadingPlaceStore()
        return recorded.reduce(into: [:]) { records, slug in records[slug] = places.record(for: slug) }
    }

    private static var recorded: Set<String> {
        #if DEBUG && targetEnvironment(simulator)
        if DebugLaunchRoute.isUITestLaunch { return uiTestReads }
        #endif
        return ReadingHistory().slugs
    }

    #if DEBUG && targetEnvironment(simulator)
    /// COMIC_UI_TEST_READS names the comics ("<slug>,<slug>") whose real pages a UI test's Library looks at; nothing of
    /// them is left from before. What an earlier test read in any other comic is not this one's.
    private static var uiTestReads: Set<String> {
        guard DebugLaunchRoute.isUITestLaunch else { return [] }
        let slugs = ProcessInfo.processInfo.environment["COMIC_UI_TEST_READS"]?.split(separator: ",").map(String.init)
        return Set(slugs ?? [])
    }
    #endif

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

/// What only the published comic itself says: its languages, whether it can be read aloud and how its first pages look.
struct ComicDetails: Equatable, Sendable {
    let title: String
    let summary: String
    let rating: String?
    let pages: Int
    /// The cover the reader shows, for a comic the Library has no card of any more.
    let cover: URL?
    /// The editions' language tags, the author's own language first, and the one the comic opens in by itself.
    let editions: [String]
    let originalEdition: String
    let readsAloud: Bool
    let readsRightToLeft: Bool
    let lookInside: [LookInside.Page]
    /// The width of a page over its height, when it is known before a picture is here.
    let pageShape: Double?
    /// Which issue it is, for a comic whose series the Library may not know.
    let series: SeriesPlace?

    /// The editions' names, in English as everywhere in the app.
    var languages: [String] { editions.map(ReaderEditionMenu.name(of:)) }

    init(_ book: PublishedBook) {
        let pages = book.pages(in: book.defaultLanguage)
        title = book.preview.title
        summary = book.preview.synopsis
        rating = book.preview.rating
        self.pages = book.preview.pageCount
        cover = pages.first { $0.id == LetterSource.cover }?.imageURL
        editions = book.languages
        originalEdition = book.defaultLanguage
        readsAloud = pages.contains { !$0.isWithheld && !$0.narrationLines.isEmpty }
        readsRightToLeft = book.isRightToLeft
        lookInside = LookInside.first(of: pages.compactMap {
            LookInside.Page(number: $0.number, picture: $0.imageURL, letters: $0.letters, sheet: $0.sheet,
                            isWithheld: $0.isWithheld, needsWebRenderer: $0.needsWebRenderer)
        })
        pageShape = book.pageShape
        series = book.series.map { SeriesPlace(series: $0.slug, title: $0.title, number: $0.n, count: $0.count) }
    }

    /// Reads the published comic. With `policy` `.safe` a waking studio or a dropped connection is asked again quietly,
    /// as in the reader; without any connection there is nothing to wait for. The book is held for the reader, which
    /// often opens it next.
    static func load(_ link: PublishedComicLink, policy: RequestPolicy) async throws -> ComicDetails {
        let content = PublicationContentSource.current
        let book = try await QuietRetry.run(policy: policy, sleep: { seconds in
            guard await !NetworkStatus.shared.isOffline else { throw PublishedComicError.temporarilyUnavailable }
            try await QuietRetry.taskSleep(seconds)
        }, classify: PublishedComicError.outcome(of:)) {
            try await content.loadBook(link)
        }
        await HeldComics.shared.keep(book, for: link)
        return ComicDetails(book)
    }
}
