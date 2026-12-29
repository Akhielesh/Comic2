import SwiftUI
import UIKit

/// The shell opens the reader under this name (`PublishedReaderView(initialURL:)`).
typealias PublishedReaderView = ReaderScreen

/// The published reader (EXPERIENCE § 5). The screen owns the link, the loaded book, the edition, the place in it and
/// where that is kept, whether the bars show, and the sheets; the rest of `Reader/` draws it: `ReaderStates` (the link
/// form, loading, failure and no-pages states), `ReaderPages` (the pager and what lies over it),
/// `ReaderLeafView` (a page or a spread), `ReaderEndCard`, `ReaderChrome` (the bottom bar, the More menu and the page
/// chooser), `EditionMenu`, `TranscriptPanel`, `ReaderSettingsPage`, and `ReadToMeBar` and `NarrationHighlight`.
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
    @AppStorage(ReaderPreferenceKey.room) private var room = ReaderRoom.system
    @AppStorage(ReaderPreferenceKey.keepsScreenOn) private var keepsScreenOn = true

    @State private var input: String
    @State private var lookup: Lookup?
    @State private var phase: Phase
    /// The edition on screen; empty until a book has opened.
    @State private var language = ""
    @State private var pageNumber: Int?
    @State private var isAtEnd = false
    @State private var chrome = ReaderChromeState()
    @State private var images = ReaderPageImages()
    @State private var editions = ReaderEditionPages()
    @State private var connection = ReaderConnection()
    @State private var nextStory = ReaderNextStory.looking
    @State private var browser: BrowserPage?
    @State private var choosingPage = false
    @State private var choosingEdition = false
    @State private var showsSettings = false
    @State private var showsTranscript = false
    /// What was asked for while the transcript's sheet was up: it shows once that sheet has gone.
    @State private var afterTranscript: (() -> Void)?
    @State private var hasChosenInitialLayout = false
    /// Whether this window's transcript is open, and with which comic: a comic that comes back after the system ended
    /// the app comes back with it.
    @SceneStorage("reader.transcript") private var keptTranscript = ""
    /// The comic has an edition in the person's own language, and they have not said yet which one to read.
    @State private var editionOffer: EditionOffer?
    /// Opened from Look inside: the page is not the person's place until they turn one.
    @State private var isGlancing: Bool
    /// This comic, just after it was hidden here, while Undo is offered.
    @State private var justHidden: HiddenComics.Entry?
    /// The reader opened on the link form, so there the person can enter another link.
    private let opensLinkForm: Bool

    private struct Lookup: Equatable {
        let id = UUID()
        let link: PublishedComicLink
    }

    private enum Phase {
        case form, loading, ready(PublishedBook), failed(PublishedComicError)
    }

    init(initialURL: URL? = nil) {
        let text = initialURL?.absoluteString ?? ""
        let initial = PublishedComicLink(text).map { Lookup(link: $0) }
        _input = State(initialValue: text)
        _lookup = State(initialValue: initial)
        _phase = State(initialValue: initial == nil ? .form : .loading)
        _isGlancing = State(initialValue: ReadingGlance.isGlance(initialURL))
        opensLinkForm = initial == nil
    }

    var body: some View {
        let activeLookup = scenePhase == .active ? lookup : nil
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
            guard case .ready(let book) = phase, let link = lookup?.link else { return }
            choose(edition: edition, in: book, link: link)
            openTranscript(with: keptComic(book, link: link))
        }
        .onAppear {
            images.resume()
            keepTranscript()
        }
        .onDisappear {
            images.pause()
            if let slug = lookup?.link.slug { ReadingSyncStore.shared.closed(slug) }
            changeKeptTranscript { $0.readerClosed() }
        }
        .onChange(of: showsTranscript) { keepTranscript() }
        .onChange(of: lookup?.link.slug) { before, _ in
            if let before { ReadingSyncStore.shared.closed(before) }
        }
        // The shell takes back a request for the comic it opened; the next story may have followed since.
        .withdrawsReadToMe(for: lookup?.link.slug)
        .task { connection.start() }
        .task(id: activeLookup) {
            guard let activeLookup else { return }
            if case .failed(let problem) = phase, problem.closesComic { return }
            await load(activeLookup)
        }
        .onChange(of: connection.kind) { old, new in
            guard old == .offline, new != .offline else { return }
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
            if let gone, let link = lookup?.link, gone.slug == link.slug { fail(.inactive, link: link) }
        }
        .onChange(of: OfflineLibrary.shared.renewal) { _, renewed in
            // So did this one: the comic shows other pages now, and one may have been taken out.
            if case .ready = phase, let renewed, renewed.slug == lookup?.link.slug { refresh() }
        }
        .onChange(of: isDone, initial: true) { _, isDone in doneChanged?(isDone) }
    }

    /// Nothing is left to read here: the End card shows, or the comic will not open.
    private var isDone: Bool {
        switch phase {
        case .ready: return isAtEnd
        case .failed(let problem): return problem.closesComic
        case .form, .loading: return false
        }
    }

    @ViewBuilder
    private var stage: some View {
        switch phase {
        case .form:
            ReaderLinkForm(input: $input, open: openInput)
        case .loading:
            inRoom(ReaderLoadingState(comic: knownComic, palette: palette))
        case .failed(let error):
            inRoom(ReaderErrorState(error: error, isOffline: connection.kind == .offline, link: lookup?.link,
                                    palette: palette, goToLibrary: goToLibrary, retry: reload, openWeb: openBrowser,
                                    enterAnotherLink: opensLinkForm ? { enterAnotherLink() } : nil))
        case .ready(let book):
            if let lookup { reader(book, link: lookup.link) }
        }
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
        case .loading: return knownComic?.title ?? ""
        case .failed: return ""
        }
    }

    /// The comic as the Library knows it, for its cover and title before the book is here.
    private var knownComic: LibraryComic? {
        lookup.flatMap { LibraryStore.shared.comic($0.link.slug) }
    }

    // MARK: The bars

    /// The bar's buttons, on the reader's own paper once a comic is opening.
    private var barInk: Color {
        if case .form = phase { return DSColor.ink }
        return palette.ink
    }

    private var showsComicTitle: Bool {
        if case .form = phase { return false }
        return !navigationTitle.isEmpty
    }

    /// The whole title on two lines, where the system's own would cut it after a few words. The bar does not grow, so at
    /// the largest text sizes a long press shows it large, as it does the bar's buttons.
    private var comicTitle: some View {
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
    /// around the screen.
    private var showsChrome: Bool {
        guard case .ready = phase else { return true }
        return chrome.isShown || barsStay
    }

    private var barsStay: Bool { voiceOverIsOn || switchControlIsOn }

    private var chromeMotion: Animation? { reduceMotion ? nil : .easeInOut(duration: 0.2) }

    private var transcriptPlace: TranscriptPlace {
        TranscriptPlace(isCompactWidth: widthClass == .compact, isCompactHeight: heightClass == .compact,
                        isAccessibilitySize: typeSize.isAccessibilitySize)
    }

    private var showsTranscriptSheet: Bool { showsTranscript && transcriptPlace == .sheet }

    /// Shows something over the pages. One sheet shows at a time, so the transcript's goes first.
    private func overPages(_ show: @escaping () -> Void) {
        guard showsTranscriptSheet else {
            show()
            return
        }
        afterTranscript = show
        showsTranscript = false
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
        nextStory = .looking
        hasChosenInitialLayout = false
        editionOffer = nil
        // Not the person's doing, so nothing is kept of it: the next comic opens its words once its edition is settled.
        showsTranscript = false
        afterTranscript = nil
        isGlancing = false
        justHidden = nil
        chrome = ReaderChromeState()
        images.clear()
        phase = .loading
        lookup = Lookup(link: link)
    }

    /// Opens the comic, or looks whether the open one has changed. A slow or waking studio is asked again quietly while
    /// the comic opens; pages already on screen stay until the person or the connection comes back.
    private func load(_ target: Lookup) async {
        // The comic's own page has just read it: it opens at once, and is then asked for as when coming back to it.
        if case .loading = phase, ReadingConnection.now != .offline, connection.kind != .offline,
           let held = HeldComics.shared.book(for: target.link) {
            show(held, link: target.link)
        }
        var policy = RequestPolicy.safe
        if case .ready = phase { policy = .once }
        let content = content
        let connection = connection
        do {
            let book = try await QuietRetry.run(policy: policy, sleep: { seconds in
                // Without a connection there is nothing to wait for: the reader says so, and opens the comic once back.
                guard await connection.kind != .offline else { throw PublishedComicError.temporarilyUnavailable }
                try await QuietRetry.taskSleep(seconds)
            }, classify: PublishedComicError.outcome(of:)) {
                try await content.loadBook(target.link)
            }
            guard !Task.isCancelled, lookup == target else { return }
            HeldComics.shared.keep(book, for: target.link)
            show(book, link: target.link)
        } catch {
            guard !Task.isCancelled, lookup == target, !PageLoadProblem.isCancellation(error) else { return }
            fail(PublishedComicError(loading: error), link: target.link)
        }
    }

    /// A book that has just loaded, for the first time or again on returning to the app; the second time the place on
    /// screen stays.
    private func show(_ book: PublishedBook, link: PublishedComicLink) {
        let places = ReadingPlaceStore()
        if book.isUnlisted {
            places.forget(link.slug)
            ReadingSyncStore.shared.forget(link.slug)
        }
        let isOpening = language.isEmpty
        let record = keepsPlace(book, link: link) ? places.record(for: link.slug) : nil
        var opened: ReadingStart?
        if isOpening {
            let account = keepsPlace(book, link: link) ? ReadingSyncStore.shared.place(in: link.slug) : nil
            let linkEdition = link.language == nil ? nil : book.selectedLanguage
            let start = ReadingStart(linkPage: link.page, linkEdition: linkEdition, record: record,
                                     earlierPage: keepsPlace(book, link: link) ? places.plainPage(for: link.slug) : nil,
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
            if editionOffer == nil { openTranscript(with: keptComic(book, link: link)) }
        } else if !book.languages.contains(language) {
            language = book.selectedLanguage
        }
        editions.forget()
        let pages = editions.pages(of: book, in: language)
        let index = pageNumber.map { book.index(for: $0, in: pages) } ?? book.initialPage(in: pages)
        let page = pages.indices.contains(index) ? pages[index] : nil
        pageNumber = page?.number
        // Opening a finished comic to look at its cover does not start it again; turning a page does.
        if let opened, let page, keepsPlace(book, link: link), !isGlancing {
            if opened.isFinished {
                places.openAgain(link.slug, lastPage: pages.last?.number)
            } else {
                places.open(opened, at: page.number, of: pages.map(\.number), for: link.slug)
                // Opening is no turn of a page, but a link to one is.
                if link.page != nil, let readAt = opened.readAt {
                    reached(page.number, in: book, link: link, at: readAt)
                }
            }
        }
        phase = .ready(book)
        guard !hasChosenInitialLayout else { return }
        hasChosenInitialLayout = true
        if let page, !page.isWithheld, page.needsWebRenderer, browser == nil, connection.kind != .offline,
           OfflineLibrary.shared.connection != .none {
            browser = BrowserPage(url: book.webURL(page: page.number, language: language), mode: .original)
        }
    }

    private func fail(_ problem: PublishedComicError, link: PublishedComicLink) {
        // Pages on screen stay unless the comic is gone, and nothing is said about it.
        if case .ready = phase, !problem.closesComic { return }
        if problem.closesComic {
            HeldComics.shared.forget(link.slug)
            ReadingPlaceStore().forget(link.slug)
            ReadingSyncStore.shared.forget(link.slug)
            pageNumber = nil
        }
        editionOffer = nil
        choosingPage = false
        choosingEdition = false
        showsSettings = false
        showsTranscript = false
        afterTranscript = nil
        browser = nil
        phase = .failed(problem)
    }

    private func refresh() {
        guard let link = lookup?.link else { return }
        lookup = Lookup(link: link)
    }

    private func enterAnotherLink() {
        lookup = nil
        input = ""
        phase = .form
    }

    private func reload() {
        guard let link = lookup?.link else { return }
        phase = .loading
        lookup = Lookup(link: link)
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
        guard case .ready(let book) = phase, let link = lookup?.link else { return }
        let comic = keptComic(book, link: link)
        changeKeptTranscript { $0.turned(on: showsTranscript, with: comic, atLargeText: typeSize.isAccessibilitySize) }
    }

    private func changeKeptTranscript(_ change: (inout KeptTranscript) -> Void) {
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
    private func startLikeThis(_ link: PublishedComicLink) -> (() -> Void)? {
        let isSignedIn = AccountSession.shared.phase == .signedIn
        guard !link.isEmbed, StudioOriginals.edition(link.slug) != nil,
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
    private func reader(_ book: PublishedBook, link: PublishedComicLink) -> some View {
        let pages = editions.pages(of: book, in: language)
        if pages.isEmpty {
            inRoom(ReaderNoPagesState(palette: palette, close: { dismiss() }))
        } else {
            let index = book.index(for: pageNumber ?? pages[0].number, in: pages)
            let url = book.webURL(page: pages[index].number, language: language)
            // In steps, so the compiler types each part on its own.
            let page = pagesView(book, pages: pages, index: index, link: link)
                .toolbar { readerToolbar(book, link: link, pageURL: url) }
                .toolbar(showsChrome ? .visible : .hidden, for: .navigationBar)
                .readerBar(palette, scheme: roomScheme)
            let sheets = page
                .sheet(isPresented: $choosingPage) {
                    ReaderPageChooser(pages: pages, current: index, images: images,
                                      choose: { move(to: ReaderPosition(page: $0), by: .controls, in: book, link: link) },
                                      close: { choosingPage = false })
                }
                .sheet(isPresented: $showsSettings) {
                    ReaderSettingsPage(creatorTurn: ReaderBookFacts(book, slug: link.slug).creatorTurn,
                                       language: language)
                }
                .overlay(alignment: .topTrailing) {
                    // On iPad the list is a popover: it points to the menus at the top, not to the middle of the page.
                    Color.clear
                        .frame(width: 44, height: 1)
                        .accessibilityHidden(true)
                        .confirmationDialog("Edition", isPresented: $choosingEdition, titleVisibility: .visible) {
                            ForEach(book.languages, id: \.self) { code in
                                Button(ReaderEditionMenu.name(of: code)) { choose(edition: code, in: book, link: link) }
                            }
                        }
                }
            sheets
                .focusedSceneValue(\.editionCommand, book.languages.count > 1
                                   ? ScreenCommand { overPages { choosingEdition = true } } : nil)
                .focusedSceneValue(\.transcriptCommand, ScreenCommand { showsTranscript.toggle() })
                .readerKeepsScreenOn(keepsScreenOn && scenePhase == .active)
                .onChange(of: book.webURL(page: pages[0].number, language: language), initial: true) { _, shown in
                    linkChanged?(shown)
                }
                .publishedComicActivity(book.isUnlisted || link.isEmbed || browser != nil ? nil : url)
                .task(id: search(for: link.slug, at: index, of: pages.count)) {
                    guard let search = search(for: link.slug, at: index, of: pages.count) else { return }
                    let next = await ReaderNextStory.find(after: search.slug, rating: book.preview.rating,
                                                          isOffline: search.isOffline)
                    guard !Task.isCancelled, lookup?.link.slug == search.slug else { return }
                    nextStory = next.map { .story($0) } ?? .nothing
                }
        }
    }

    private func pagesView(_ book: PublishedBook, pages: [PublishedBookPage], index: Int,
                           link: PublishedComicLink) -> some View {
        ReaderPages(
            book: book, facts: ReaderBookFacts(book, slug: link.slug),
            shareURL: book.webURL(page: pages[0].number, language: language),
            pages: pages, position: ReaderPosition(page: index, isAtEnd: isAtEnd), language: language,
            images: images, connection: connection.kind, nextStory: offeredStory, palette: palette,
            colorScheme: roomScheme, isReading: isReading, showsChrome: showsChrome,
            keptComic: keptComic(book, link: link), barsStay: barsStay,
            transcriptPlace: transcriptPlace, showsTranscript: $showsTranscript, justHidden: $justHidden,
            move: { move(to: $0, by: $1, in: book, link: link) },
            rememberPlace: { rememberPlace(in: link.slug) },
            toggleChrome: { withAnimation(chromeMotion) { chrome.toggle() } },
            readingChanged: { isOn, isPlaying in
                withAnimation(chromeMotion) { chrome.reading(isOn: isOn, isPlaying: isPlaying) }
            },
            sawLastPage: {
                guard keepsPlace(book, link: link), !isGlancing, let last = pages.last?.number,
                      let readAt = ReadingPlaceStore().sawLastPage(last, of: link.slug) else { return }
                reached(last, in: book, link: link, at: readAt)
            },
            transcriptClosed: {
                let next = afterTranscript
                afterTranscript = nil
                next?()
            },
            choosePage: { overPages { choosingPage = true } },
            openOriginal: { page in
                let url = book.webURL(page: page.number, language: language)
                overPages { browser = BrowserPage(url: url, mode: .original) }
            },
            openWeb: { page in openBrowser(book.webURL(page: page.number, language: language)) },
            openNext: { story, aloud in
                guard let next = PublishedComicLink(story.link.absoluteString) else { return }
                LibraryStore.shared.opened(story)
                if aloud { ReadToMeRequest.shared.ask(for: next.slug, in: presentations) }
                open(next)
            },
            goToLibrary: goToLibrary,
            startLikeThis: startLikeThis(link),
            close: { dismiss() }
        )
        .environment(\.colorScheme, roomScheme)
        .environment(\.comicSafety, safety(for: book, link: link))
    }

    @ToolbarContentBuilder
    private func readerToolbar(_ book: PublishedBook, link: PublishedComicLink,
                               pageURL: URL) -> some ToolbarContent {
        ToolbarItemGroup(placement: .primaryAction) {
            if book.languages.count > 1 {
                ReaderEditionMenu(languages: book.languages, selection: language) { code in
                    choose(edition: code, in: book, link: link)
                }
                .tint(barInk)
            }
            ReaderMoreMenu(title: book.title(in: language), pageURL: pageURL,
                           offlineSlug: offlineSlug(of: book, link: link),
                           safety: safety(for: book, link: link),
                           openSettings: { overPages { showsSettings = true } },
                           openWeb: { openBrowser(pageURL) },
                           overPages: overPages)
                .tint(barInk)
        }
    }

    /// Reporting and hiding the comic on screen. A report from the End card is about the whole comic.
    private func safety(for book: PublishedBook, link: PublishedComicLink) -> ComicSafety {
        let title = book.preview.title.isEmpty ? "Untitled comic" : book.preview.title
        let subject = ReportSubject(slug: link.slug, title: title, page: isAtEnd ? nil : pageNumber)
        return ComicSafety(slug: link.slug, canHide: !book.isUnlisted,
                           report: { overPages { _ = presentations.present(ReportLayer(subject: subject)) } },
                           hide: {
                               let comic = HiddenComics.Entry(id: link.slug, title: title)
                               HiddenComicsStore.shared.hide(comic)
                               // The notice and its Undo go with the bars, which a tap on the End card may have put away.
                               withAnimation(chromeMotion) {
                                   chrome.show()
                                   justHidden = comic
                               }
                               HiddenComicNotice.announce(comic)
                           })
    }

    /// Only a comic in the Library can be kept offline.
    private func offlineSlug(of book: PublishedBook, link: PublishedComicLink) -> String? {
        link.isEmbed || book.isUnlisted || book.preview.rating == nil ? nil : link.slug
    }

    private var roomScheme: ColorScheme { room.colorScheme(following: systemScheme) }
    private var palette: ReaderPalette { ReaderPalette(colorScheme: roomScheme) }

    /// Nothing covers the pages: Read to me stops, and the keys and the fold rest, under a sheet, whether it is the
    /// reader's own or a layer over it, such as a report.
    private var isReading: Bool { !showsModal && isOnTop }

    private var isOnTop: Bool { presentations.layers.entries.last?.style.isFullScreen != false }

    /// Something of the reader's own covers the pages, or is about to. The transcript does not: it goes along with them.
    private var showsModal: Bool { showsSheet || editionOffer != nil }

    private var showsSheet: Bool { browser != nil || choosingPage || choosingEdition || showsSettings }

    private func move(to target: ReaderPosition, by source: ReaderTurnSource, in book: PublishedBook,
                      link: PublishedComicLink) {
        let pages = editions.pages(of: book, in: language)
        guard pages.indices.contains(target.page) else { return }
        let page = pages[target.page]
        guard page.number != pageNumber || target.isAtEnd != isAtEnd else { return }
        pageNumber = page.number
        isAtEnd = target.isAtEnd
        if source.turnsPage { isGlancing = false }
        withAnimation(chromeMotion) { chrome.turned(by: source, isAtEnd: target.isAtEnd) }
        if target.isAtEnd {
            if keepsPlace(book, link: link), let last = pages.last?.number,
               let readAt = ReadingPlaceStore().finish(link.slug) {
                reached(last, in: book, link: link, at: readAt)
            }
        } else if source.turnsPage || !isFinished(link.slug) {
            keepPlace(in: book, link: link)
        }
        if source.saysPage(isAtEnd: target.isAtEnd) {
            UIAccessibility.post(notification: .pageScrolled, argument: target.isAtEnd ? "The End"
                                 : page.spokenLabel(lastNumber: pages.last?.number ?? 0))
        }
    }

    /// For a turn that may be taken back: the answer makes it none. The page is the one from before, a look inside is
    /// still one, and the kept place, its time and what has yet to go to the account are what they were.
    private func rememberPlace(in slug: String) -> () -> Void {
        let page = pageNumber, wasAtEnd = isAtEnd, wasGlancing = isGlancing
        let kept = ReadingPlaceStore().kept(of: slug)
        let pending = ReadingSyncStore.shared.pending(in: slug)
        return {
            guard lookup?.link.slug == slug, pageNumber != page || isAtEnd != wasAtEnd else { return }
            pageNumber = page
            isAtEnd = wasAtEnd
            isGlancing = wasGlancing
            // The bars stay away, as after any tap at the side; the End card may have brought them.
            withAnimation(chromeMotion) { chrome.turned(by: .edgeTap, isAtEnd: wasAtEnd) }
            ReadingPlaceStore().putBack(kept, of: slug)
            ReadingSyncStore.shared.takeBack(in: slug, to: pending)
        }
    }

    /// Only the lettering changes: the page stays, and a comic that was read stays read.
    private func choose(edition: String, in book: PublishedBook, link: PublishedComicLink) {
        guard edition != language, book.languages.contains(edition) else { return }
        let page = pageNumber
        language = edition
        let pages = editions.pages(of: book, in: edition)
        if let page, !pages.isEmpty { pageNumber = pages[book.index(for: page, in: pages)].number }
        if let slug = keptComic(book, link: link), !isGlancing {
            ReadingPlaceStore().choose(edition: edition, for: slug)
        }
    }

    // MARK: The place

    /// An unlisted comic and one inside another page leave no place behind.
    private func keepsPlace(_ book: PublishedBook, link: PublishedComicLink) -> Bool {
        !book.isUnlisted && !link.isEmbed
    }

    /// The comic's id, where reading it may leave something on this device.
    private func keptComic(_ book: PublishedBook, link: PublishedComicLink) -> String? {
        keepsPlace(book, link: link) ? link.slug : nil
    }

    /// Read to its end, here or on another device, and not started again since.
    private func isFinished(_ slug: String) -> Bool {
        ReadingPlaceStore().isFinished(slug, account: ReadingSyncStore.shared.place(in: slug))
    }

    private func keepPlace(in book: PublishedBook, link: PublishedComicLink) {
        guard keepsPlace(book, link: link), !isGlancing, let pageNumber else { return }
        let isLast = editions.pages(of: book, in: language).last?.number == pageNumber
        guard let readAt = ReadingPlaceStore().save(page: pageNumber, edition: language, isLast: isLast,
                                                    for: link.slug) else { return }
        reached(pageNumber, in: book, link: link, at: readAt)
    }

    /// A place the person has just come to goes along to their other devices, if they sync them.
    private func reached(_ page: Int, in book: PublishedBook, link: PublishedComicLink, at readAt: Date) {
        let last = editions.pages(of: book, in: language).last?.number ?? 0
        ReadingSyncStore.shared.turned(to: page, of: last, in: link.slug, at: readAt)
    }

    // MARK: The next story

    /// One look for the next story; the connection coming back is a reason for another.
    private struct StorySearch: Hashable {
        let slug: String
        let isOffline: Bool
    }

    /// The last pages are near, so the End card is ready when it comes. Nil when there is nothing to look for.
    private func search(for slug: String, at index: Int, of count: Int) -> StorySearch? {
        guard offeredStory.offer == nil, isAtEnd || index >= count - 2 else { return nil }
        return StorySearch(slug: slug, isOffline: connection.kind == .offline)
    }

    /// The next story, unless it was hidden after it was found; another is looked for then.
    private var offeredStory: ReaderNextStory {
        if let comic = nextStory.offer?.comic, HiddenComicsStore.shared.isHidden(comic.id) { return .looking }
        return nextStory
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
