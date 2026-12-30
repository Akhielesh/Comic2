import SwiftUI
import UIKit

/// The shell opens the reader under this name (`PublishedReaderView(initialURL:)`).
typealias PublishedReaderView = ReaderScreen

/// The published reader (EXPERIENCE § 5). The screen owns the link, the loaded book, the edition, the place in it and
/// where that is kept, whether the bars show, and the sheets; the rest of `Reader/` draws it: `ReaderStates` (the link
/// form, loading, failure and no-pages states), `PublishedSetPage` and `ComingSoonPage` (a link to a series, a collection
/// or a comic that is not out yet), `ReaderPages` (the pager and what lies over it),
/// `ReaderLeafView` (a page or a spread), `ReaderEndCard`, `ReaderChrome` (the bottom bar, the More menu and the page
/// chooser), `EditionMenu`, `TranscriptPanel`, `ReaderSettingsPage`, and `ReadToMeBar` and `NarrationHighlight`.
///
/// One of the person's own comics is read here too, through its `OwnComicSource` (§ 5.10). It is asked for once, when it
/// opens, and nothing of it is kept, shared or told to the system.
@MainActor
struct ReaderScreen: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.openURL) private var openURL
    @Environment(\.publicationContent) private var content
    @Environment(\.colorScheme) private var systemScheme
    @Environment(\.accessibilityVoiceOverEnabled) private var voiceOverIsOn
    @Environment(\.accessibilitySwitchControlEnabled) private var switchControlIsOn
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.horizontalSizeClass) private var widthClass
    @Environment(\.verticalSizeClass) private var heightClass
    @Environment(\.readerLinkChanged) private var linkChanged
    @Environment(\.readerDoneChanged) private var doneChanged
    @Environment(\.openStudioPath) private var openStudioPath
    @Environment(\.startComicLike) private var startComicLike
    @Environment(PresentationStack.self) private var presentations
    @Environment(\.presentedLayer) private var layer
    @AppStorage(ReaderPreferenceKey.room) private var room = ReaderRoom.system
    @AppStorage(ReaderPreferenceKey.keepsScreenOn) private var keepsScreenOn = true
    @AppStorage(ReaderPreferenceKey.keepsButtons) private var keepsButtons = false

    @State private var input: String
    @State private var lookup: Lookup?
    @State private var phase: Phase
    /// The edition on screen; empty until a book has opened.
    @State private var language = ""
    /// The page on screen by its `place`. What is kept, sent or reported has `ownNumber`.
    @State private var pageNumber: Int?
    @State private var isAtEnd = false
    /// What brought the reader to that page.
    @State private var turnedBy = ReaderTurnSource.controls
    @State private var chrome = ReaderChromeState()
    @State private var light = ReaderScreenLight()
    @State private var images = ReaderPageImages()
    @State private var editions = ReaderEditionPages()
    @State private var connection = ReaderConnection()
    @State private var nextStory = ReaderNextStory.looking
    /// The comic names its series, which could not be read when the next story was looked for.
    @State private var missesSeries = false
    /// The next story opens from its link alone.
    @State private var nextLeavesNoTrace = false
    /// The clock by which the next issue is still to come.
    @State private var releaseTime = ReleaseClock.now
    @State private var calendarEntry: CalendarSheet.Entry?
    @State private var browser: BrowserPage?
    @State private var choosingPage = false
    @State private var chosenPage: Int?
    @State private var choosingEdition = false
    @State private var showsSettings = false
    /// The person has it open. It may step aside meanwhile (`TranscriptStanding`).
    @State private var showsTranscript = false
    @State private var transcriptGivesWay = TranscriptGivesWay.no
    @State private var endCardStands = false
    /// What was asked for while the transcript's sheet was up: it shows once that sheet has gone.
    @State private var afterTranscript: (() -> Void)?
    /// Whether this window's transcript is open, and with which comic: a comic that comes back after the system ended
    /// the app comes back with it.
    @SceneStorage("reader.transcript") private var keptTranscript = ""
    /// The comic has an edition in the person's own language, and they have not said yet which one to read.
    @State private var editionOffer: EditionOffer?
    /// Opened from Look inside: the page is not the person's place until they turn one.
    @State private var isGlancing: Bool
    /// This comic, just after it was hidden here, while Undo is offered.
    @State private var justHidden: HiddenComics.Entry?
    @State private var blockAsk = BlockAsk()
    /// The reader opened on the link form, so there the person can enter another link.
    private let opensLinkForm: Bool
    /// The collection whose page this reader was opened from.
    private let collection: PublishedSet?
    /// The person's own comic; nil for a published one.
    private let own: OwnComicSource?
    /// The Studio at the own comic's Read tab.
    private let openStudio: (() -> Void)?

    private struct Lookup: Equatable {
        let id = UUID()
        let comic: ReaderComic
    }

    private enum Phase {
        case form, loading, ready(PublishedBook), failed(PublishedComicError)
        /// The link opens no comic, but the page of a series or a collection, or of a comic that is not out yet.
        case set(PublishedSet), comingSoon(PublishedTeaser)
        /// The person's own comic.
        case stopped(OwnReaderStop)
    }

    init(initialURL: URL? = nil, from collection: PublishedSet? = nil) {
        let text = initialURL?.absoluteString ?? ""
        let initial = PublishedComicLink(text).map { Lookup(comic: .published($0)) }
        _input = State(initialValue: text)
        _lookup = State(initialValue: initial)
        _phase = State(initialValue: initial == nil ? .form : .loading)
        _isGlancing = State(initialValue: ReadingGlance.isGlance(initialURL))
        opensLinkForm = initial == nil
        self.collection = collection
        own = nil
        openStudio = nil
    }

    init(own source: OwnComicSource, openStudio: @escaping () -> Void) {
        _input = State(initialValue: "")
        _lookup = State(initialValue: Lookup(comic: .own(source.comic)))
        _phase = State(initialValue: .loading)
        _isGlancing = State(initialValue: false)
        opensLinkForm = false
        collection = nil
        own = source
        self.openStudio = openStudio
    }

    var body: some View {
        // The person's own comic is read once: coming back to the app asks for nothing.
        let activeLookup = own != nil || scenePhase == .active ? lookup : nil
        followsComic(
            NavigationStack {
                stage
                    .navigationTitle(navigationTitle)
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button { dismiss() } label: {
                                // The name shows large when the button is held at the accessibility text sizes.
                                Label("Close", systemImage: "xmark")
                                    .labelStyle(.iconOnly)
                                    .font(.body.weight(.semibold))
                            }
                            .tint(barInk)
                            .accessibilityLabel("Close")
                            .accessibilityHint("Back to where you were.")
                            .accessibilityInputLabels(["Close", "Done"])
                            .accessibilityIdentifier("sharedLink.close")
                        }
                        if showsComicTitle {
                            ToolbarItem(placement: .principal) { comicTitle }
                        }
                    }
            }
            .tint(DSColor.ink)
            .environment(\.locale, Locale(identifier: "en"))
            .environment(\.layoutDirection, .leftToRight)
            .statusBarHidden(!showsChrome)
            .persistentSystemOverlays(showsChrome ? .automatic : .hidden)
            .sheet(item: browserPage(.original)) { page in originalLayout(page) }
            .safariSheet(item: browserPage(.browser), url: \.url)
            .keepsOffline(showsModal: showsModal || showsTranscriptSheet)
            .asksForEdition($editionOffer, isCovered: showsSheet || showsTranscriptSheet || !isOnTop) { edition in
                guard case .ready(let book) = phase, let comic = lookup?.comic else { return }
                choose(edition: edition, in: book, of: comic)
                openTranscript(with: keptComic(book, of: comic))
            }
            .onAppear {
                images.resume()
                keepTranscript()
            }
            .onDisappear {
                images.pause()
                if let slug = lookup?.comic.slug { ReadingSyncStore.shared.closed(slug) }
                changeKeptTranscript { $0.readerClosed() }
            }
            .onChange(of: showsTranscript) { keepTranscript() }
            .onChange(of: lookup?.comic.slug) { before, _ in
                if let before { ReadingSyncStore.shared.closed(before) }
            }
            // The shell takes back a request for the comic it opened; the next story may have followed since.
            .withdrawsReadToMe(for: lookup?.comic.readAloudID)
            .task { connection.start() }
            .task(id: activeLookup) {
                guard let activeLookup else { return }
                if let own { return await load(own, for: activeLookup) }
                switch phase {
                case .failed(let problem) where problem.closesComic: return
                // Only the person asks whether it is out. The page looks at the clock by itself.
                case .comingSoon: return
                // Coming back to a page that was just read asks for nothing.
                case .set: if let link = activeLookup.comic.link, HeldSets.shared.set(for: link) != nil { return }
                default: break
                }
                await load(activeLookup)
            }
        )
    }

    /// The comic, the connection and the copies on the device change while the reader is open.
    private func followsComic(_ view: some View) -> some View {
        view
            .onChange(of: own?.version) {
                // The comic has changed since it was opened.
                if case .ready = phase, let book = own?.book { show(own: book) }
            }
            .onChange(of: own?.ending) { _, ending in
                if ending == .gone { stop(.gone) }
            }
            .onChange(of: own?.isClosed) { _, isClosed in
                guard isClosed == true else { return }
                images.clear()
                editions.forget()
                stop(nil)
            }
            .onChange(of: connection.kind) { old, new in
                guard own == nil, old == .offline, new != .offline else { return }
                switch phase {
                // Back online: a comic that could not open for want of a connection opens by itself.
                case .failed(.temporarilyUnavailable): reload()
                // One that was read from its copy is checked, so a comic that is gone does not stay open.
                case .ready: refresh()
                default: break
                }
            }
            .onChange(of: OfflineLibrary.shared.withdrawal) { _, gone in
                // The answer came after the copy had been opened.
                guard let gone, let comic = lookup?.comic, let link = comic.link, gone.slug == comic.slug else { return }
                if let instead = gone.instead { show(instead, for: link) } else { fail(.inactive, comic: comic) }
            }
            .onChange(of: OfflineLibrary.shared.renewal) { _, renewed in
                // So did this one: the comic shows other pages now, and one may have been taken out.
                if case .ready = phase, let renewed, renewed.slug == lookup?.comic.slug { refresh() }
            }
            .onChange(of: isDone, initial: true) { _, isDone in doneChanged?(isDone) }
            .onChange(of: keepsButtons) { _, keepsThem in
                // Meanwhile turns have put them away without anybody seeing it.
                if !keepsThem { withAnimation(chromeMotion) { chrome.show() } }
            }
    }

    /// Nothing is left to read here: the End card shows, or the comic will not open.
    private var isDone: Bool {
        switch phase {
        case .ready: return isAtEnd
        case .failed(let problem): return problem.closesComic
        case .stopped(let reason): return reason == .gone
        case .set, .comingSoon: return true
        case .form, .loading: return false
        }
    }

    @ViewBuilder
    private var stage: some View {
        switch phase {
        case .form:
            ReaderLinkForm(input: $input, open: openInput)
        case .loading:
            inRoom(ReaderLoadingState(comic: knownComic, own: ownCard, palette: palette))
        case .failed(let error):
            inRoom(ReaderErrorState(error: error, isOffline: connection.kind == .offline, link: lookup?.comic.link,
                                    palette: palette, goToLibrary: goToLibrary, retry: reload, openWeb: openBrowser,
                                    enterAnotherLink: opensLinkForm ? { enterAnotherLink() } : nil))
        case .stopped(let reason):
            inRoom(OwnReaderStopState(reason: reason, palette: palette, retry: reload, openStudio: openStudio,
                                      close: { dismiss() }))
        case .ready(let book):
            if let lookup { reader(book, of: lookup.comic) }
        case .set(let set):
            if let link = lookup?.comic.link {
                page(of: link, leavesNoTrace: set.leavesNoTrace) { PublishedSetPage(page: set, link: link) }
            }
        case .comingSoon(let teaser):
            if let link = lookup?.comic.link {
                page(of: link, leavesNoTrace: teaser.leavesNoTrace) {
                    ComingSoonPage(teaser: teaser, link: link) { await readReleased(link) }
                }
            }
        }
    }

    /// A page on the app's own paper. It goes along to the person's other devices only when anybody can find it, and not
    /// while a comic lies over it.
    private func page(of link: PublishedComicLink, leavesNoTrace: Bool, @ViewBuilder _ page: () -> some View) -> some View {
        page()
            .publishedComicActivity(leavesNoTrace || !isOnTop ? nil : link.url)
            .onChange(of: link.url, initial: true) { _, shown in linkChanged?(shown) }
            .id(link.slug)
    }

    /// The reader's own paper and light, from the moment it opens.
    private func inRoom(_ state: some View) -> some View {
        state
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(palette.paper, ignoresSafeAreaEdges: .all)
            .environment(\.colorScheme, roomScheme)
            .readerBar(palette, scheme: roomScheme)
    }

    private func originalLayout(_ page: BrowserPage) -> some View {
        NavigationStack {
            WebStudioView(destination: .publication(page.url))
                .navigationTitle("Original layout")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Done") { browser = nil }
                    }
                }
        }
    }

    /// `browser` while it is a page of `mode`: the original layout shows in a sheet, a web page in Safari.
    private func browserPage(_ mode: BrowserPage.Mode) -> Binding<BrowserPage?> {
        Binding(
            get: { browser?.mode == mode ? browser : nil },
            set: { page in
                if page == nil && browser?.mode == mode { browser = nil }
            }
        )
    }

    private var navigationTitle: String {
        switch phase {
        case .ready(let book): return book.title(in: language)
        case .form: return "Open shared link"
        case .loading: return knownComic?.title ?? ownCard?.title ?? ""
        case .set(let set): return set.title
        case .comingSoon(let teaser): return teaser.title
        case .failed, .stopped: return ""
        }
    }

    /// The person's own comic as My comics has it.
    private var ownCard: MyComic? {
        guard let id = own?.comic.id.uuidString.lowercased() else { return nil }
        return MyComicsStore.shared.comics?.first { $0.id.lowercased() == id }
    }

    /// The comic as the Library knows it, for its cover and title before the book is here.
    private var knownComic: LibraryComic? {
        lookup?.comic.slug.flatMap { LibraryStore.shared.comic($0) }
    }

    // MARK: The bars

    /// The bar's buttons, on the reader's own paper once a comic is opening.
    private var barInk: Color { isOnAppPaper ? DSColor.ink : palette.ink }

    /// The form and the pages that are no comic. Their bar is the app's, and they say their title themselves.
    private var isOnAppPaper: Bool {
        switch phase {
        case .form, .set, .comingSoon: return true
        case .loading, .ready, .failed, .stopped: return false
        }
    }

    private var showsComicTitle: Bool { !isOnAppPaper && !navigationTitle.isEmpty }

    @ViewBuilder
    private var comicTitle: some View {
        if case .ready(let book) = phase, let series = book.series, lookup?.comic.link?.isEmbed == false {
            seriesTitle(series)
        } else {
            plainTitle
        }
    }

    /// An issue's title, and under it which one of its series it is: the way to the others.
    private func seriesTitle(_ series: PublishedSeriesPointer) -> some View {
        let isLow = heightClass == .compact
        let layout = isLow ? AnyLayout(HStackLayout(spacing: 8)) : AnyLayout(VStackLayout(spacing: 1))
        let position = SeriesPlan.position(series.n, of: series.count)
        let title = navigationTitle
        return Button { overPages { openSeries(series.slug) } } label: {
            layout {
                Text(title)
                    .font(.subheadline.weight(.semibold))
                    .lineLimit(1)
                HStack(spacing: 3) {
                    Text(position)
                        .monospacedDigit()
                        .lineLimit(1)
                    Image(systemName: "chevron.forward")
                        .imageScale(.small)
                        .fontWeight(.semibold)
                }
                .font(.caption)
                .fixedSize()
            }
            .foregroundStyle(palette.ink)
            .frame(minWidth: 44, minHeight: isLow ? 32 : 44)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .hoverEffect(.highlight)
        .environment(\.colorScheme, roomScheme)
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
        .accessibilityLabel([title, series.title == title ? nil : series.title, position].compactMap { $0 }
            .joined(separator: ", "))
        .accessibilityHint("Shows all issues.")
        .accessibilityInputLabels([title, "All issues", position])
        .accessibilityShowsLargeContentViewer { Text("\(title), \(position)") }
        .accessibilityIdentifier("reader.series")
    }

    private func openSeries(_ slug: String) {
        presentations.showSeries(slug)
    }

    /// The whole title on two lines, where the system's own would cut it after a few words. The bar does not grow, so at
    /// the largest text sizes a long press shows it large, as it does the bar's buttons.
    private var plainTitle: some View {
        Text(navigationTitle)
            .font(.subheadline.weight(.semibold))
            .lineLimit(heightClass == .compact ? 1 : 2)
            .minimumScaleFactor(0.7)
            .multilineTextAlignment(.center)
            .foregroundStyle(palette.ink)
            .environment(\.colorScheme, roomScheme)
            .dynamicTypeSize(...DynamicTypeSize.xLarge)
            .accessibilityShowsLargeContentViewer()
            .accessibilityAddTraits(.isHeader)
            .accessibilityIdentifier("reader.title")
    }

    /// The bars hide only while a book is read, and never while VoiceOver or Switch Control needs them to move
    /// around the screen, or the person wants their buttons to stay.
    private var showsChrome: Bool {
        guard case .ready = phase else { return true }
        return chrome.isShown || barsStay || keepsButtons
    }

    /// For VoiceOver and Switch Control, with which a vertical comic is turned page by page as well.
    private var barsStay: Bool { voiceOverIsOn || switchControlIsOn }

    private var chromeMotion: Animation? { reduceMotion ? nil : .easeInOut(duration: 0.2) }

    private var transcriptPlace: TranscriptPlace {
        TranscriptPlace(isCompactWidth: widthClass == .compact, isCompactHeight: heightClass == .compact,
                        isAccessibilitySize: typeSize.isAccessibilitySize)
    }

    /// The transcript's sheet is up, and has not been asked to step aside.
    private var showsTranscriptSheet: Bool {
        transcriptPlace == .sheet && TranscriptStanding(isOpen: showsTranscript, place: .sheet, isAtEnd: endCardStands,
                                                        givesWay: transcriptGivesWay).shows
    }

    /// Shows something over the pages. One sheet shows at a time, so the transcript's goes first, and is back once the
    /// other has gone.
    private func overPages(_ show: @escaping () -> Void) {
        let isInTheWay = showsTranscriptSheet
        // Also while the End card has it step aside: a page chosen in the list brings it back.
        if showsTranscript, transcriptPlace == .sheet { transcriptGivesWay = .asked }
        if isInTheWay { afterTranscript = show } else { show() }
    }

    // MARK: Opening

    private func openInput() {
        guard let link = PublishedComicLink(input) else { return }
        open(link)
    }

    private func open(_ link: PublishedComicLink) {
        language = ""
        pageNumber = nil
        isAtEnd = false
        turnedBy = .controls
        nextStory = .looking
        missesSeries = false
        nextLeavesNoTrace = false
        calendarEntry = nil
        editionOffer = nil
        // Not the person's doing, so nothing is kept of it: the next comic opens its words once its edition is settled.
        showsTranscript = false
        transcriptGivesWay = .no
        endCardStands = false
        afterTranscript = nil
        isGlancing = false
        justHidden = nil
        chosenPage = nil
        chrome = ReaderChromeState()
        images.clear()
        phase = .loading
        lookup = Lookup(comic: .published(link))
    }

    /// Opens the comic, or looks whether the open one has changed. A slow or waking studio is asked again quietly while
    /// the comic opens; pages already on screen stay until the person or the connection comes back.
    private func load(_ target: Lookup) async {
        guard let link = target.comic.link else { return }
        // The comic's own page has just read it: it opens at once, and is then asked for as when coming back to it.
        if case .loading = phase, ReadingConnection.now != .offline, connection.kind != .offline,
           let held = HeldComics.shared.book(for: link) {
            show(held, link: link)
        }
        // Another page has just read this series.
        if case .loading = phase, let held = HeldSets.shared.set(for: link) { return show(.set(held), for: link) }
        var policy = RequestPolicy.safe
        switch phase {
        case .ready, .set: policy = .once
        default: break
        }
        let content = content
        let connection = connection
        do {
            let book = try await QuietRetry.run(policy: policy, sleep: { seconds in
                // Without a connection there is nothing to wait for: the reader says so, and opens the comic once back.
                guard await connection.kind != .offline else { throw PublishedComicError.temporarilyUnavailable }
                try await QuietRetry.taskSleep(seconds)
            }, classify: PublishedComicError.outcome(of:)) {
                try await content.loadBook(link)
            }
            guard !Task.isCancelled, lookup == target else { return }
            HeldComics.shared.keep(book, for: link)
            show(book, link: link)
        } catch {
            guard !Task.isCancelled, lookup == target, !PageLoadProblem.isCancellation(error) else { return }
            if let instead = error as? PublishedInstead { return show(instead, for: link) }
            fail(PublishedComicError(loading: error), comic: target.comic)
        }
    }

    // MARK: A link that opens no comic

    private func show(_ instead: PublishedInstead, for link: PublishedComicLink) {
        putAwayWhatIsOver()
        images.clear()
        switch instead {
        case .set(let set):
            set.keepsItsCoversPrivate()
            HeldSets.shared.keep(set, for: link)
            phase = .set(set)
        case .comingSoon(let teaser):
            if let cover = teaser.cover, teaser.leavesNoTrace { CoverImageLoader.shared.keepsNoFile(of: [cover]) }
            // It may have been out before: what was kept of it goes, as with a comic that is gone.
            HeldComics.shared.forget(link.slug)
            ReadingPlaceStore().forget(link.slug)
            ReadingSyncStore.shared.forget(link.slug)
            language = ""
            pageNumber = nil
            isAtEnd = false
            phase = .comingSoon(teaser)
        }
    }

    /// The person taps Read now: one request. The answer for the page when the comic did not open.
    private func readReleased(_ link: PublishedComicLink) async -> ReleaseAnswer? {
        let target = lookup
        do {
            let book = try await content.loadBook(link)
            guard !Task.isCancelled, lookup == target else { return nil }
            show(book, link: link)
        } catch {
            guard !Task.isCancelled, lookup == target, let target,
                  !PageLoadProblem.isCancellation(error) else { return nil }
            if let instead = error as? PublishedInstead {
                show(instead, for: link)
                guard case .comingSoon(let teaser) = instead, teaser.releaseAt <= ReleaseClock.now else { return nil }
                return .notYet(teaser.releaseAt)
            }
            let problem = PublishedComicError(loading: error)
            guard !problem.closesComic else {
                fail(problem, comic: target.comic)
                return nil
            }
            return .problem(connection.kind == .offline ? "You’re offline. Try again once you’re back online."
                            : problem.localizedDescription)
        }
        return nil
    }

    /// A book that has just loaded, for the first time or again on returning to the app; the second time the place on
    /// screen stays.
    private func show(_ book: PublishedBook, link: PublishedComicLink) {
        let comic = ReaderComic.published(link)
        let places = ReadingPlaceStore()
        if book.isUnlisted {
            places.forget(link.slug)
            ReadingSyncStore.shared.forget(link.slug)
        }
        let isOpening = language.isEmpty
        let record = keepsPlace(book, of: comic) ? places.record(for: link.slug) : nil
        var opened: ReadingStart?
        if isOpening {
            let account = keepsPlace(book, of: comic) ? ReadingSyncStore.shared.place(in: link.slug) : nil
            let linkEdition = link.language == nil ? nil : book.selectedLanguage
            let start = ReadingStart(linkPage: link.page, linkEdition: linkEdition, record: record,
                                     earlierPage: keepsPlace(book, of: comic) ? places.plainPage(for: link.slug) : nil,
                                     account: account, editions: book.languages, defaultEdition: book.selectedLanguage,
                                     lastPage: { book.pages(in: $0).last?.number })
            language = start.edition
            pageNumber = start.page
            opened = start
            if link.language == nil, !link.isEmbed, !isGlancing {
                let hasPlace = record != nil || places.earlierPage(for: link.slug) != nil
                editionOffer = EditionOffer(preferred: DeviceLanguages.preferred, editions: book.languages,
                                            original: start.edition, hasPlace: hasPlace)
            }
            // While the person is asked, the words wait for the edition they choose.
            if editionOffer == nil { openTranscript(with: keptComic(book, of: comic)) }
        } else if !book.languages.contains(language) {
            language = book.selectedLanguage
        }
        editions.forget()
        let pages = editions.pages(of: book, in: language)
        let index = pageNumber.map { book.index(for: $0, in: pages) } ?? book.initialPage(in: pages)
        let page = pages.indices.contains(index) ? pages[index] : nil
        pageNumber = page?.place
        // Opening a finished comic to look at its cover does not start it again; turning a page does.
        if let opened, let page, keepsPlace(book, of: comic), !isGlancing {
            if opened.isFinished {
                places.openAgain(link.slug, lastPage: pages.last?.number)
            } else {
                places.open(opened, at: page.number, of: pages.map(\.number), for: link.slug)
                // Opening is no turn of a page, but a link to one is.
                if link.page != nil, let readAt = opened.readAt {
                    reached(page.number, in: book, slug: link.slug, at: readAt)
                }
            }
        }
        phase = .ready(book)
    }

    private func fail(_ problem: PublishedComicError, comic: ReaderComic) {
        // Pages on screen stay unless the comic is gone, and nothing is said about it.
        switch phase {
        case .ready, .set: if !problem.closesComic { return }
        default: break
        }
        if problem.closesComic {
            if let slug = comic.slug {
                HeldComics.shared.forget(slug)
                HeldSets.shared.forget(slug)
                ReadingPlaceStore().forget(slug)
                ReadingSyncStore.shared.forget(slug)
            }
            pageNumber = nil
        }
        putAwayWhatIsOver()
        phase = .failed(problem)
    }

    /// The question about the edition, and every sheet.
    private func putAwayWhatIsOver() {
        editionOffer = nil
        choosingPage = false
        choosingEdition = false
        showsSettings = false
        showsTranscript = false
        transcriptGivesWay = .no
        afterTranscript = nil
        browser = nil
        calendarEntry = nil
    }

    // MARK: The person's own comic

    /// Asks for it once. While the studio is slow or waking it is asked again quietly, as for any comic.
    private func load(_ source: OwnComicSource, for target: Lookup) async {
        guard case .loading = phase, !source.isClosed else { return }
        if source.book == nil {
            let connection = connection
            let outcome = await source.open(.safe) { seconds in
                guard await connection.kind != .offline else { throw URLError(.notConnectedToInternet) }
                try await QuietRetry.taskSleep(seconds)
            }
            guard !Task.isCancelled, lookup == target, !source.isClosed else { return }
            switch outcome.step(at: .opening) {
            case .show, .showEmpty: break
            case .openStudio:
                openStudio?()
                return
            case .leave: return dismiss()
            case .sayOffline: return stop(.offline)
            default: return stop(.failed)
            }
        }
        if let book = source.book { show(own: book) }
    }

    /// The comic as it was opened, or another version of it: the edition stays, and so does the page, or the one before it
    /// when it has gone.
    private func show(own book: PublishedBook) {
        guard let comic = own?.comic else { return }
        if language.isEmpty {
            let last = OwnReaderMemory.shared.place(in: comic.id)
            language = [comic.language, last?.language].lazy
                .compactMap { EditionTag.match($0, in: book.languages) }.first ?? book.selectedLanguage
            pageNumber = comic.page ?? last?.page
            // The words open at the largest text sizes, because lettering inside art cannot grow.
            showsTranscript = typeSize.isAccessibilitySize
        } else if !book.languages.contains(language) {
            language = book.selectedLanguage
        }
        editions.forget()
        let pages = editions.pages(of: book, in: language)
        let index = pageNumber.map { book.index(atOrBefore: $0, in: pages) } ?? 0
        pageNumber = pages.indices.contains(index) ? pages[index].place : nil
        phase = .ready(book)
    }

    /// Nil goes back to the empty page, for a comic that has been closed.
    private func stop(_ reason: OwnReaderStop?) {
        putAwayWhatIsOver()
        phase = reason.map { .stopped($0) } ?? .loading
    }

    private func keepOwnPlace(in comic: OwnComic) {
        guard let page = ownNumber else { return }
        OwnReaderMemory.shared.keep(isAtEnd ? nil : OwnReaderMemory.Place(page: page, language: language), in: comic.id)
    }

    private func refresh() {
        guard let comic = lookup?.comic else { return }
        lookup = Lookup(comic: comic)
    }

    private func enterAnotherLink() {
        lookup = nil
        input = ""
        phase = .form
    }

    private func reload() {
        guard let comic = lookup?.comic else { return }
        phase = .loading
        lookup = Lookup(comic: comic)
    }

    // MARK: The transcript

    /// The words open with a comic that comes back with them, and at the largest text sizes, because lettering inside art
    /// cannot grow.
    private func openTranscript(with comic: String?) {
        var opens = false
        changeKeptTranscript { opens = $0.opens(comic, atLargeText: typeSize.isAccessibilitySize) }
        showsTranscript = opens
    }

    private func keepTranscript() {
        guard case .ready(let book) = phase, let comic = lookup?.comic else { return }
        let kept = keptComic(book, of: comic)
        changeKeptTranscript { $0.turned(on: showsTranscript, with: kept, atLargeText: typeSize.isAccessibilitySize) }
    }

    private func changeKeptTranscript(_ change: (inout KeptTranscript) -> Void) {
        guard own == nil else { return }
        var kept = KeptTranscript(stored: keptTranscript)
        #if DEBUG && targetEnvironment(simulator)
        // A UI test starts with a reader nobody has used.
        if DebugLaunchRoute.isUITestLaunch { kept = KeptTranscript() }
        #endif
        change(&kept)
        if kept.stored != keptTranscript { keptTranscript = kept.stored }
    }

    // MARK: Leaving

    /// The Library at its start. The shell answers that in whichever window is in use, so with two in use, or while
    /// something under the reader has to finish first, the reader only closes.
    private func goToLibrary() {
        let inUse = UIApplication.shared.connectedScenes.filter { $0.activationState == .foregroundActive }
        guard inUse.count < 2, presentations.letsAllClose else {
            dismiss()
            return
        }
        WaysIn.shared.ask(.library)
    }

    /// An Original lends its look to a new comic, as on the web's End card. The shell asks somebody signed out to sign
    /// in first.
    private func startLikeThis(_ comic: ReaderComic) -> (() -> Void)? {
        let isSignedIn = AccountSession.shared.phase == .signedIn
        guard let link = comic.link, !link.isEmbed, StudioOriginals.edition(link.slug) != nil,
              startComicLike != nil || (isSignedIn && openStudioPath != nil) else { return nil }
        let path = StudioPath.newComic(look: link.slug)
        return {
            overPages {
                if isSignedIn, let level = presentations.workspaceLevel {
                    // There is one Studio: the one under the reader goes there in place.
                    presentations.dismiss(from: level + 1)
                    StudioSession.shared.web.open(path.url)
                } else if let startComicLike {
                    startComicLike(link.slug)
                } else {
                    openStudioPath?(path.string)
                }
            }
        }
    }

    // MARK: Reading

    @ViewBuilder
    private func reader(_ book: PublishedBook, of comic: ReaderComic) -> some View {
        let pages = editions.pages(of: book, in: language)
        if pages.isEmpty {
            inRoom(ReaderNoPagesState(palette: palette, close: { dismiss() }))
        } else {
            let index = book.index(for: pageNumber ?? pages[0].place, in: pages)
            let url = book.webURL(page: pages[index].number, language: language)
            // In steps, so the compiler types each part on its own.
            let page = pagesView(book, pages: pages, index: index, comic: comic)
                .toolbar { readerToolbar(book, comic: comic, pageURL: url) }
                .toolbar(showsChrome ? .visible : .hidden, for: .navigationBar)
                .readerBar(palette, scheme: roomScheme)
            let sheets = page
                .sheet(isPresented: $choosingPage) {
                    ReaderPageChooser(pages: pages, current: index, images: images,
                                      choose: { chosenPage = $0 },
                                      close: { choosingPage = false })
                }
                .sheet(isPresented: $showsSettings) {
                    ReaderSettingsPage(creatorTurn: ReaderBookFacts(book, slug: comic.slug).creatorTurn,
                                       language: language,
                                       manner: ReadingManner(kind: book.kind, turnsOneByOne: barsStay))
                }
                .overlay(alignment: .topTrailing) {
                    // On iPad the list is a popover: it points to the menus at the top, not to the middle of the page.
                    Color.clear
                        .frame(width: 44, height: 1)
                        .accessibilityHidden(true)
                        .confirmationDialog("Edition", isPresented: $choosingEdition, titleVisibility: .visible) {
                            ForEach(book.languages, id: \.self) { code in
                                Button(ReaderEditionMenu.name(of: code)) { choose(edition: code, in: book, of: comic) }
                            }
                        }
                }
            sheets
                .focusedSceneValue(\.editionCommand, isOnTop && book.languages.count > 1
                                   ? ScreenCommand { overPages { choosingEdition = true } } : nil)
                // The End card has no words to show.
                .focusedSceneValue(\.transcriptCommand,
                                   isOnTop && !endCardStands ? ScreenCommand { showsTranscript.toggle() } : nil)
                .readerKeepsScreenOn(keepsScreenOn && scenePhase == .active && isOnTop, light: light)
                .onChange(of: book.webURL(page: pages[0].number, language: language), initial: true) { _, shown in
                    if let shown { linkChanged?(shown) }
                }
                .publishedComicActivity(book.isUnlisted || comic.link?.isEmbed != false || browser != nil || !isOnTop
                                        ? nil : url)
                .onChange(of: BlockedCreatorsStore.shared.blocking.ids) { before, now in
                    // With the block taken back, the creator's next story is a better offer than what stood in for it.
                    if !before.isSubset(of: now) { nextStory = .looking }
                }
                // Another window, or Search in it, can change what the Library shows while the End card stands here.
                .onChange(of: LibraryFilterStore.shared.filter) { nextStory = .looking }
                // The next issue's minute can come while the End card says when it will.
                .awaitsRelease(nextStory.coming?.release, now: $releaseTime)
                .calendarSheet($calendarEntry)
                .task(id: search(for: comic.slug, at: index, of: pages.count)) {
                    guard let search = search(for: comic.slug, at: index, of: pages.count) else { return }
                    let found = await ReaderNextStory.find(after: search.slug, rating: book.preview.rating,
                                                           isOffline: search.isOffline,
                                                           series: comic.link?.isEmbed == false ? book.series : nil,
                                                           collection: collection, from: content)
                    guard !Task.isCancelled, lookup?.comic.slug == search.slug else { return }
                    missesSeries = found.missesSeries
                    nextLeavesNoTrace = found.leavesNoTrace
                    nextStory = found.story
                }
        }
    }

    private func pagesView(_ book: PublishedBook, pages: [PublishedBookPage], index: Int,
                           comic: ReaderComic) -> some View {
        ReaderPages(
            book: book, facts: ReaderBookFacts(book, slug: comic.slug),
            shareURL: book.webURL(page: pages[0].number, language: language),
            pages: pages, position: ReaderPosition(page: index, isAtEnd: isAtEnd), turnedBy: turnedBy, language: language,
            images: images, connection: connection.kind, renewals: own?.renewals ?? 0, nextStory: offeredStory,
            palette: palette, colorScheme: roomScheme, isReading: isReading, showsChrome: showsChrome,
            keptComic: keptComic(book, of: comic), isGlancing: isGlancing, barsStay: barsStay, keepsButtons: keepsButtons,
            transcriptPlace: transcriptPlace, showsTranscript: $showsTranscript, transcriptGivesWay: transcriptGivesWay,
            endCardStands: $endCardStands, justHidden: $justHidden,
            chosenPage: $chosenPage,
            move: { move(to: $0, by: $1, in: book, of: comic) },
            rememberPlace: { rememberPlace(in: comic) },
            toggleChrome: { withAnimation(chromeMotion) { chrome.toggle() } },
            readingChanged: { isOn, isPlaying in
                withAnimation(chromeMotion) { chrome.reading(isOn: isOn, isPlaying: isPlaying) }
            },
            sawLastPage: {
                guard let slug = keptComic(book, of: comic), !isGlancing, let last = pages.last?.number,
                      let readAt = ReadingPlaceStore().sawLastPage(last, of: slug) else { return }
                reached(last, in: book, slug: slug, at: readAt)
            },
            // One that only steps aside is not up any more by the time this is said, and stays the person's choice.
            closesTranscriptSheet: { if showsTranscriptSheet { showsTranscript = false } },
            transcriptClosed: {
                let next = afterTranscript
                afterTranscript = nil
                next?()
            },
            choosePage: { overPages { choosingPage = true } },
            openOriginal: { page in
                guard let url = book.webURL(page: page.number, language: language) else { return }
                overPages { browser = BrowserPage(url: url, mode: .original) }
            },
            openWeb: { page in book.webURL(page: page.number, language: language).map(openBrowser) },
            openNext: { story, aloud in
                guard let next = PublishedComicLink(story.link.absoluteString) else { return }
                // One that opens from its link alone is not put on Continue reading.
                if !nextLeavesNoTrace { LibraryStore.shared.opened(LibraryStore.shared.comic(story.id) ?? story) }
                if aloud { ReadToMeRequest.shared.ask(for: next.slug, in: presentations) }
                open(next)
            },
            openStudio: openStudio,
            goToLibrary: goToLibrary,
            startLikeThis: startLikeThis(comic),
            close: { dismiss() }
        )
        .environment(\.colorScheme, roomScheme)
        // The End card of one's own comic has nothing to report or hide.
        .environment(\.comicSafety, comic.own == nil ? safety(for: book, of: comic) : nil)
        .environment(\.seriesWaysOn, comic.own == nil ? seriesWaysOn : nil)
        .modifier(TranscriptReturns(givesWay: $transcriptGivesWay, isCovered: !isReading))
        .blocksCreators(blockAsk, showsModal: showsModal || showsTranscriptSheet)
        .environment(\.readsOwnComic, comic.own != nil)
    }

    @ToolbarContentBuilder
    private func readerToolbar(_ book: PublishedBook, comic: ReaderComic,
                               pageURL: URL?) -> some ToolbarContent {
        ToolbarItemGroup(placement: .primaryAction) {
            if book.languages.count > 1 {
                ReaderEditionMenu(languages: book.languages, selection: language) { code in
                    choose(edition: code, in: book, of: comic)
                }
                .tint(barInk)
            }
            ReaderMoreMenu(title: book.title(in: language), pageURL: pageURL,
                           offlineSlug: offlineSlug(of: book, comic: comic),
                           safety: safety(for: book, of: comic),
                           openSettings: { overPages { showsSettings = true } },
                           openWeb: { pageURL.map(openBrowser) },
                           overPages: overPages)
                .tint(barInk)
        }
    }

    /// Reporting and hiding the comic on screen, and blocking its creator. A report from the End card is about the whole
    /// comic. In one's own comic a report is about the picture on screen, where there is one.
    private func safety(for book: PublishedBook, of comic: ReaderComic) -> ComicSafety? {
        let title = book.preview.title.isEmpty ? "Untitled comic" : book.preview.title
        if let ownComic = comic.own {
            let page = editions.pages(of: book, in: language).first { $0.place == pageNumber }
            guard own?.takesReports == true, !isAtEnd, let page,
                  let picture = OwnPicture(comic: ownComic.id, person: ownComic.person, pageID: page.id,
                                           number: page.number, hasPicture: !page.files.isEmpty) else { return nil }
            let subject = ReportSubject(picture: picture, title: title)
            return ComicSafety(picture: picture.name) {
                overPages { _ = presentations.present(ReportLayer(subject: subject)) }
            }
        }
        guard let slug = comic.slug else { return nil }
        let subject = ReportSubject(slug: slug, title: title, page: isAtEnd ? nil : ownNumber)
        return ComicSafety(slug: slug, canHide: !book.isUnlisted,
                           report: { overPages { _ = presentations.present(ReportLayer(subject: subject)) } },
                           hide: {
                               let comic = HiddenComics.Entry(id: slug, title: title)
                               HiddenComicsStore.shared.hide(comic)
                               showsUndo(for: comic)
                               HiddenComicNotice.announce(comic)
                           },
                           block: BlockAction(slug: slug, title: title, ask: blockAsk, presentations: presentations,
                                              clearing: overPages, blocked: {
                               // Another comic may be open by the time the account has answered.
                               guard lookup?.comic.slug == slug else { return }
                               showsUndo(for: HiddenComics.Entry(id: slug, title: title))
                               HiddenComicNotice.announceBlocked()
                           }))
    }

    /// The notice and its Undo go with the bars, which a tap on the End card may have put away.
    private func showsUndo(for comic: HiddenComics.Entry) {
        withAnimation(chromeMotion) {
            chrome.show()
            justHidden = comic
        }
    }

    /// Only a comic in the Library can be kept offline.
    private func offlineSlug(of book: PublishedBook, comic: ReaderComic) -> String? {
        book.preview.rating == nil ? nil : keptComic(book, of: comic)
    }

    private var roomScheme: ColorScheme { room.colorScheme(following: systemScheme) }
    private var palette: ReaderPalette { ReaderPalette(colorScheme: roomScheme) }

    /// Nothing covers the pages: Read to me stops, and the keys and the fold rest, under a sheet, whether it is the
    /// reader's own or a layer over it, such as a report or the page of the comic's series.
    private var isReading: Bool { !showsModal && isOnTop }

    private var isOnTop: Bool { presentations.layers.isInFront(layer) }

    /// Something of the reader's own covers the pages, or is about to. The transcript does not: it goes along with them.
    private var showsModal: Bool { showsSheet || editionOffer != nil }

    private var showsSheet: Bool {
        browser != nil || choosingPage || choosingEdition || showsSettings || calendarEntry != nil
    }

    private func move(to target: ReaderPosition, by source: ReaderTurnSource, in book: PublishedBook,
                      of comic: ReaderComic) {
        let pages = editions.pages(of: book, in: language)
        guard pages.indices.contains(target.page) else { return }
        let page = pages[target.page]
        guard page.place != pageNumber || target.isAtEnd != isAtEnd else { return }
        // Before its pictures are asked for.
        content.noticed(.asksForPage)
        pageNumber = page.place
        isAtEnd = target.isAtEnd
        turnedBy = source
        light.turned(by: source)
        if source.turnsPage { isGlancing = false }
        withAnimation(chromeMotion) { chrome.turned(by: source, isAtEnd: target.isAtEnd) }
        if target.isAtEnd {
            if let slug = keptComic(book, of: comic), let last = pages.last?.number,
               let readAt = ReadingPlaceStore().finish(slug) {
                reached(last, in: book, slug: slug, at: readAt)
            }
        } else if let slug = keptComic(book, of: comic), source.turnsPage || !isFinished(slug) {
            keepPlace(in: book, slug: slug)
        }
        if let own = comic.own { keepOwnPlace(in: own) }
        if source.saysPage(isAtEnd: target.isAtEnd) {
            UIAccessibility.post(notification: .pageScrolled, argument: target.isAtEnd ? book.endWords
                                 : page.spokenLabel(lastNumber: pages.last?.number ?? 0))
        }
    }

    /// For a turn that may be taken back: the answer makes it none. The page is the one from before, a look inside is
    /// still one, and the kept place, its time and what has yet to go to the account are what they were.
    private func rememberPlace(in comic: ReaderComic) -> () -> Void {
        let page = pageNumber, wasAtEnd = isAtEnd, wasGlancing = isGlancing
        let slug = comic.slug
        let kept = slug.map { ReadingPlaceStore().kept(of: $0) }
        let pending = slug.map { ReadingSyncStore.shared.pending(in: $0) }
        let own = comic.own.map { (id: $0.id, place: OwnReaderMemory.shared.place(in: $0.id)) }
        return {
            guard lookup?.comic == comic, pageNumber != page || isAtEnd != wasAtEnd else { return }
            pageNumber = page
            isAtEnd = wasAtEnd
            turnedBy = .edgeTap
            isGlancing = wasGlancing
            // The bars stay away, as after any tap at the side; the End card may have brought them.
            withAnimation(chromeMotion) { chrome.turned(by: .edgeTap, isAtEnd: wasAtEnd) }
            if let own { OwnReaderMemory.shared.keep(own.place, in: own.id) }
            guard let slug, let kept, let pending else { return }
            ReadingPlaceStore().putBack(kept, of: slug)
            ReadingSyncStore.shared.takeBack(in: slug, to: pending)
        }
    }

    /// Only the lettering changes: the page stays, and a comic that was read stays read.
    private func choose(edition: String, in book: PublishedBook, of comic: ReaderComic) {
        guard edition != language, book.languages.contains(edition) else { return }
        content.noticed(.asksForPage)
        let page = pageNumber
        language = edition
        let pages = editions.pages(of: book, in: edition)
        if let page, !pages.isEmpty { pageNumber = pages[book.index(for: page, in: pages)].place }
        if let slug = keptComic(book, of: comic), !isGlancing {
            ReadingPlaceStore().choose(edition: edition, for: slug)
        }
        if let own = comic.own { keepOwnPlace(in: own) }
    }

    // MARK: The place

    private func keepsPlace(_ book: PublishedBook, of comic: ReaderComic) -> Bool {
        keptComic(book, of: comic) != nil
    }

    /// The comic's id, where reading it may leave something on this device. An unlisted comic, one inside another page
    /// and the person's own leave no place behind.
    private func keptComic(_ book: PublishedBook, of comic: ReaderComic) -> String? {
        guard let link = comic.link, !link.isEmbed, !book.isUnlisted else { return nil }
        return link.slug
    }

    /// Read to its end, here or on another device, and not started again since.
    private func isFinished(_ slug: String) -> Bool {
        ReadingPlaceStore().isFinished(slug, account: ReadingSyncStore.shared.place(in: slug))
    }

    private func keepPlace(in book: PublishedBook, slug: String) {
        guard !isGlancing, let pageNumber, let page = ownNumber else { return }
        let isLast = editions.pages(of: book, in: language).last?.place == pageNumber
        guard let readAt = ReadingPlaceStore().save(page: page, edition: language, isLast: isLast, for: slug) else { return }
        reached(page, in: book, slug: slug, at: readAt)
    }

    /// The number of the page on screen, which for the recap and the cast's page is the cover's.
    private var ownNumber: Int? { pageNumber.map { max(0, $0) } }

    /// A place the person has just come to goes along to their other devices, if they sync them.
    private func reached(_ page: Int, in book: PublishedBook, slug: String, at readAt: Date) {
        let last = editions.pages(of: book, in: language).last?.number ?? 0
        ReadingSyncStore.shared.turned(to: page, of: last, in: slug, at: readAt)
    }

    // MARK: The next story

    /// One look for the next story; the connection coming back is a reason for another, and so is coming back to the end
    /// of an issue whose series did not answer.
    private struct StorySearch: Hashable {
        let slug: String
        let isOffline: Bool
        let blocked: Set<String>
        let filter: LibraryFilter
    }

    /// The last pages are near, so the End card is ready when it comes. Nil when there is nothing to look for.
    private func search(for slug: String?, at index: Int, of count: Int) -> StorySearch? {
        let story = offeredStory
        guard let slug, story.offer == nil && story.coming == nil || missesSeries,
              isAtEnd || index >= count - 2 else { return nil }
        return StorySearch(slug: slug, isOffline: connection.kind == .offline,
                           blocked: BlockedCreatorsStore.shared.blocking.ids, filter: LibraryFilterStore.shared.filter)
    }

    /// The next story, unless it can no longer be offered, as when it was hidden or the next issue's time has come;
    /// another is looked for then.
    private var offeredStory: ReaderNextStory {
        nextStory.holds(after: lookup?.comic.slug, at: releaseTime) ? nextStory : .looking
    }

    private var seriesWaysOn: SeriesWaysOn {
        SeriesWaysOn(openSeries: { slug in overPages { openSeries(slug) } }, addToCalendar: { next in
            guard let release = next.release, let link = DreamStreamHosts.publicComicLink(next.issue.slug) else { return }
            overPages { calendarEntry = CalendarSheet.Entry(title: next.eventTitle, release: release, link: link) }
        })
    }

    private func openBrowser(_ url: URL) {
        #if targetEnvironment(macCatalyst)
        openURL(url)
        #else
        overPages { browser = BrowserPage(url: url, mode: .browser) }
        #endif
    }
}

/// The open book's pages, by edition. Working them out goes through the whole comic, and the reader needs them for
/// everything it shows, also in the middle of a turn.
@MainActor
private final class ReaderEditionPages {
    private var known: [String: [PublishedBookPage]] = [:]

    func pages(of book: PublishedBook, in edition: String) -> [PublishedBookPage] {
        if let pages = known[edition] { return pages }
        let pages = book.pages(in: edition)
        known[edition] = pages
        return pages
    }

    /// Another book opens, or the same one with other pages.
    func forget() {
        known = [:]
    }
}

private extension View {
    /// The navigation bar on the reader's paper, in the light of its room.
    func readerBar(_ palette: ReaderPalette, scheme: ColorScheme) -> some View {
        toolbarBackground(palette.paper, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
            .toolbarColorScheme(scheme, for: .navigationBar)
    }
}

private struct ReaderLinkChangedKey: EnvironmentKey {
    static var defaultValue: (@MainActor (URL) -> Void)? { nil }
}

private struct ReaderDoneChangedKey: EnvironmentKey {
    static var defaultValue: (@MainActor (Bool) -> Void)? { nil }
}

extension EnvironmentValues {
    /// Called with the comic's link in the edition on screen when the reader opens one, changes the edition, or goes on
    /// to the next story, so that whoever brings the reader back after a relaunch brings back that comic.
    var readerLinkChanged: (@MainActor (URL) -> Void)? {
        get { self[ReaderLinkChangedKey.self] }
        set { self[ReaderLinkChangedKey.self] = newValue }
    }

    /// Called with true when the reader has nothing left to read, on its End card or with a comic that will not open,
    /// and with false once it has, so that Continue reading and Read to me go to another comic meanwhile.
    var readerDoneChanged: (@MainActor (Bool) -> Void)? {
        get { self[ReaderDoneChangedKey.self] }
        set { self[ReaderDoneChangedKey.self] = newValue }
    }
}

private struct BrowserPage: Identifiable {
    enum Mode { case browser, original }
    let id = UUID()
    let url: URL
    let mode: Mode
}
