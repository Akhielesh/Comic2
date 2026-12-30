import SwiftUI

/// A comic before it is read: its cover on a band of the cover's own colours, Read, what it is about, its first pages
/// and its facts. It draws at once from the card the Library has. What only the published comic itself says comes a
/// moment later, into places that are kept for it. Share and the rest are in the bar, which takes over the title, and
/// then Read, when they have scrolled away.
struct LibraryComicPage: View {
    let id: String
    let filter: LibraryFilter
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(LibraryScreen.self) private var screen
    @Environment(PresentationStack.self) private var presentations
    @Environment(OfflineAsk.self) private var offlineAsk: OfflineAsk?
    @Environment(BlockAsk.self) private var blockAsk: BlockAsk?
    @Environment(\.openLibraryComic) private var open
    @Environment(\.startComicLike) private var startComicLike
    @OpenComicWindow private var openInNewWindow
    /// The controls beside the cover do not grow with the window, only with the text.
    @ScaledMetric(relativeTo: .headline) private var controlsWidth: CGFloat = 420
    @State private var problem: PublishedComicError?
    @State private var attempt = 0
    @State private var reading: Task<Void, Never>?
    @State private var pictureRound = 0
    @State private var scroll = ComicPageScroll()
    @State private var titleIsGone = false
    @State private var readIsGone = false
    /// The series the Library knew when the page opened: its line under the title is there from the first moment, or it
    /// does not come. What is learned later stands at the end of the facts.
    @State private var seriesUnderTitle: SeriesPlace?
    /// What the series goes on with after this issue, if it had been read to its end by the time the page came on screen:
    /// the buttons are laid out once, and what another device tells later changes none of them under a finger.
    @State private var following: NextStoryOffer?
    @State private var hasAppeared = false

    private var store: LibraryStore { .shared }
    private var place: String { "page/" + id }
    private var details: ComicDetails? { store.details[id] }

    /// The comic was taken down: there is nothing to read or to share.
    private var isGone: Bool { problem?.closesComic == true }

    /// What the published comic says is still on its way.
    private var isWaiting: Bool { details == nil && problem == nil }

    /// The Library's card, or, for a page brought back after its comic left the kept copy, the published comic's own.
    private var comic: LibraryComic? {
        if let known = store.comic(id) { return known }
        guard let details, let link = DreamStreamHosts.publicComicLink(id) else { return nil }
        let comic = LibraryComic(id: id, link: link, title: details.title, summary: details.summary,
                                 rating: details.rating ?? "", pages: details.pages, cover: details.cover,
                                 readsRightToLeft: details.readsRightToLeft)
        return comic.isListable ? comic : nil
    }

    var body: some View {
        GeometryReader { geometry in
            let library = LibraryMetrics(width: geometry.size.width)
            ScrollView {
                page(library, height: geometry.size.height)
                    .padding(.top, ComicPageMetrics.topSpace)
                    .padding(.bottom, 32)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .onGeometryChange(for: CGFloat.self) { page in
                        // Further up the band has left the screen, and there is nothing to move.
                        max(-1_200, page.frame(in: .named(ComicPageScroll.space)).minY)
                    } action: { top in
                        scroll.top = top
                    }
            }
            .coordinateSpace(.named(ComicPageScroll.space))
            .refreshable { await refresh() }
            .background(alignment: .topLeading) {
                if let comic {
                    ComicPageBand(comic: comic, layout: layout(of: comic, library, height: geometry.size.height),
                                  library: library, insets: geometry.safeAreaInsets, scroll: scroll)
                }
            }
        }
        .background(DSColor.paper.ignoresSafeArea())
        .tint(DSColor.ink)
        .navigationTitle(comic?.title ?? "Comic")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.visible, for: .navigationBar)
        .toolbar { bar }
        .onAppear {
            guard !hasAppeared else { return }
            hasAppeared = true
            seriesUnderTitle = SeriesPlace(of: id, in: store.catalog)
            lookAhead()
        }
        // Back from the reader, which may have come to the end. Its place is taken here first: the screen under this page
        // takes it too, but nothing says which of the two is told first.
        .onChange(of: presentations.showsLayers) { _, shows in
            guard !shows else { return }
            store.noteReading()
            lookAhead()
        }
        .task(id: attempt) { await read() }
        .onDisappear {
            reading?.cancel()
            reading = nil
        }
        // The connection or the person is back: what the page still lacks is read once more.
        .onChange(of: NetworkStatus.shared.isOffline) { _, isOffline in
            if !isOffline { readWhatIsMissing() }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active, problem != nil { readWhatIsMissing() }
        }
        // The reader over this page, or the check of the kept copies, was told that the comic is gone.
        .onChange(of: details == nil) { _, isMissing in
            if isMissing, problem == nil, reading == nil { attempt += 1 }
        }
    }

    private func layout(of comic: LibraryComic, _ library: LibraryMetrics, height: CGFloat) -> ComicPageMetrics {
        ComicPageMetrics(library, height: height, isLandscape: comic.isOriginal && comic.isLandscape,
                         isAccessibilitySize: typeSize.isAccessibilitySize)
    }

    @ViewBuilder
    private func page(_ library: LibraryMetrics, height: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 32) {
            if let comic {
                let layout = layout(of: comic, library, height: height)
                about(comic, layout)
                    .padding(.horizontal, library.margin)
                lookInside(comic, library, height: height)
                if !layout.isSideBySide {
                    facts(comic)
                        .libraryReadableWidth()
                        .padding(.horizontal, library.margin)
                }
                if let related = LibraryShelves.related(to: comic, in: store.catalog, filter: filter) {
                    LibraryShelfRow(shelf: LibraryShelf(kind: .new, title: related.title, items: related.items),
                                    metrics: library, place: "related/" + id)
                }
            } else if let problem {
                unavailable(problem)
                    .padding(.horizontal, library.margin)
            } else {
                ComicPageWait()
            }
        }
    }

    // MARK: Reading what the published comic says

    private func readWhatIsMissing() {
        if details == nil, !isGone { attempt += 1 }
    }

    /// Pull to refresh.
    private func refresh() async {
        ReadingSyncStore.shared.refresh(.pull)
        await read(again: true)
        pictureRound += 1
    }

    /// One read at a time: whoever asks while one is under way waits for that one.
    private func read(again: Bool = false) async {
        if let reading { return await reading.value }
        let task = Task { await readDetails(again: again) }
        reading = task
        await task.value
        if reading == task { reading = nil }
    }

    private func readDetails(again: Bool) async {
        guard let address = DreamStreamHosts.publicComicLink(id),
              let link = PublishedComicLink(address.absoluteString) else { return }
        let isKnown = details != nil
        // A page opened again reads its comic again, so the reader can open with it; not in Low Data Mode.
        let isDue = !isKnown || again
            || (HeldComics.shared.book(for: link) == nil && LookInside.mayFetch(on: .now))
        if isDue {
            do {
                let loaded = try await ComicDetails.load(link, policy: isKnown ? .once : .safe)
                guard !Task.isCancelled else { return }
                store.keep(loaded, for: id)
                problem = nil
            } catch {
                guard !Task.isCancelled, !PageLoadProblem.isCancellation(error) else { return }
                let found = PublishedComicError(loading: error)
                if found.closesComic { store.forgetPlace(in: id) }
                // While the page has all it shows, there is nothing to say.
                if found.closesComic || !isKnown { problem = found }
                return
            }
        }
        await fetchOpeningPictures(of: link)
    }

    /// The pictures of the page the reader would open at, so it opens on the page itself.
    private func fetchOpeningPictures(of link: PublishedComicLink) async {
        guard LookInside.mayFetch(on: .now) else { return }
        for picture in HeldComics.shared.openingPictures(of: link) {
            _ = try? await PublicationContentSource.current.loadGlimpse(picture)
        }
    }

    // MARK: The bar

    @ToolbarContentBuilder private var bar: some ToolbarContent {
        // The page's own heading is the title, and VoiceOver's: the bar only shows it once that has scrolled away.
        ToolbarItem(placement: .principal) {
            Text(comic?.title ?? "")
                .font(.headline)
                .lineLimit(1)
                .foregroundStyle(DSColor.ink)
                .dynamicTypeSize(...DynamicTypeSize.xLarge)
                .opacity(titleIsGone ? 1 : 0)
                .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: titleIsGone)
                .accessibilityHidden(true)
        }
        if let comic, !isGone {
            // Share gives its place to Read and waits in the menu: on an iPhone SE the title needs the rest.
            ToolbarItem(placement: .primaryAction) {
                if readIsGone {
                    // The same as the filled button that has scrolled away.
                    let next = nextIssue(after: comic)
                    let title = next?.title
                        ?? ComicPageFacts.shortReadTitle(savedPage: savedPage(in: comic), isRead: isRead)
                    Button(title) { if let next { readNext(next.comic) } else { read(comic) } }
                        .accessibilityHint("Opens the reader.")
                        .accessibilityInputLabels([title, "Read"])
                        .accessibilityIdentifier("comic.barRead")
                } else {
                    LibraryShareLink(comic: comic)
                        .accessibilityLabel("Share")
                        .accessibilityIdentifier("comic.share")
                }
            }
        }
        ToolbarItem(placement: .primaryAction) {
            if let comic { more(comic) }
        }
    }

    private func more(_ comic: LibraryComic) -> some View {
        let actions = LibraryComicActions(comic: comic, place: place, screen: screen, open: open,
                                          presentations: presentations, offlineAsk: offlineAsk, blockAsk: blockAsk,
                                          openWindow: openInNewWindow, startLike: startComicLike)
        return Menu {
            if !isGone {
                actions.windowItem
                if readIsGone { LibraryShareLink(comic: comic) }
                Button { screen.copyLink(to: comic) } label: { Label("Copy link", systemImage: "link") }
                actions.startLikeThisItem
                Divider()
            }
            ComicSafetyItems(safety: actions.safety)
        } label: {
            Label("More", systemImage: DSSymbol.more)
        }
        .accessibilityHint(isGone ? "Report or hide this comic."
                            : openInNewWindow == nil ? "Copy the link, report or hide this comic."
                            : "Open it in a new window, copy the link, report or hide this comic.")
        .accessibilityIdentifier("comic.more")
    }

    // MARK: The page

    private func about(_ comic: LibraryComic, _ layout: ComicPageMetrics) -> some View {
        let arrangement = layout.isSideBySide
            ? AnyLayout(HStackLayout(alignment: .top, spacing: ComicPageMetrics.gap))
            : AnyLayout(VStackLayout(alignment: .leading, spacing: 20))
        let edge: HorizontalAlignment = layout.isCentred ? .center : .leading
        return arrangement {
            LibraryCoverArt(comic: comic, longEdge: layout.longEdge,
                            alignment: layout.isSideBySide ? .topLeading : .bottom)
                .frame(width: layout.cover.width, height: layout.cover.height)
                // One shadow for the cover, and none for the letters on it.
                .compositingGroup()
                .libraryZoomSource(comic, place: place)
                .shadow(color: DSColor.readerNight.opacity(0.22), radius: 14, x: 0, y: 10)
                .frame(maxWidth: layout.isCentred ? .infinity : nil)
            VStack(alignment: edge, spacing: 20) {
                heading(comic, layout, edge)
                if isGone {
                    Text("This comic isn’t available any more.")
                        .font(.headline)
                        .foregroundStyle(DSColor.ink)
                        .multilineTextAlignment(layout.isCentred ? .center : .leading)
                        .fixedSize(horizontal: false, vertical: true)
                } else {
                    controls(comic, layout)
                        .frame(maxWidth: layout.isSideBySide ? controlsWidth : .infinity)
                }
                if !comic.summary.isEmpty {
                    ComicSynopsis(text: comic.summary, mayCut: layout.isCentred)
                        .libraryReadableWidth()
                }
                if layout.isSideBySide {
                    facts(comic)
                        .libraryReadableWidth()
                }
            }
            .frame(maxWidth: .infinity, alignment: layout.isCentred ? .center : .leading)
        }
    }

    private func heading(_ comic: LibraryComic, _ layout: ComicPageMetrics, _ edge: HorizontalAlignment) -> some View {
        VStack(alignment: edge, spacing: 6) {
            Text(comic.title)
                .font(.system(layout.isSideBySide ? .largeTitle : .title, design: .serif, weight: .bold))
                .foregroundStyle(DSColor.ink)
                .lineLimit(layout.isCentred ? 3 : nil)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier("comic.title")
                .onGeometryChange(for: Bool.self) { title in
                    title.frame(in: .named(ComicPageScroll.space)).maxY < 0
                } action: { isGone in
                    titleIsGone = isGone
                }
            if let seriesUnderTitle { seriesLine(seriesUnderTitle) }
            VStack(alignment: edge, spacing: 2) {
                Text(ComicPageFacts.line(comic))
                    .accessibilityIdentifier("comic.facts")
                Text(ComicPageFacts.byline(comic))
            }
            .font(.subheadline)
            .foregroundStyle(DSColor.muted)
            .fixedSize(horizontal: false, vertical: true)
        }
        .multilineTextAlignment(layout.isCentred ? .center : .leading)
    }

    /// "Issue 2 of 4 · Night Market", the way to the others.
    private func seriesLine(_ place: SeriesPlace) -> some View {
        // The place for the finger is larger than the words, which stand as close to the title as the facts do.
        let around: CGFloat = 12
        return SeriesLink(series: place.id, filter: filter, spoken: place.spoken, isCollection: place.isCollection) { leads in
            seriesWords(place, leads: leads)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.vertical, around)
                .frame(minWidth: 44, minHeight: 44)
        }
        .accessibilityInputLabels([place.line, place.title, "Series"])
        .accessibilityIdentifier("comic.series")
        .padding(.vertical, -around)
    }

    /// The mark goes along with the last word, however the line wraps.
    private func seriesWords(_ place: SeriesPlace, leads: Bool) -> Text {
        guard leads else { return Text(place.line) }
        return Text(place.line) + Text("\u{00A0}") + Text(Image(systemName: "chevron.right")).font(.caption.weight(.semibold))
    }

    // MARK: The controls

    private func savedPage(in comic: LibraryComic) -> Int? { store.reading.unfinishedPage(of: comic) }

    /// Read to its end, here or on another of the person's devices.
    private var isRead: Bool { store.read.contains(id) }

    /// "Read in Hindi", for a comic that has not been opened on this device yet.
    private func offer(for comic: LibraryComic) -> EditionOffer? {
        guard let details else { return nil }
        let places = ReadingPlaceStore()
        let hasPlace = store.keepsPlace(in: id) || places.record(for: id) != nil
            || places.earlierPage(for: id) != nil
        return EditionOffer(preferred: DeviceLanguages.preferred, editions: details.editions,
                            original: details.originalEdition, hasPlace: hasPlace)
    }

    /// Opens the comic where the person is in it. The page has asked which edition already, so the reader does not.
    private func read(_ comic: LibraryComic, in edition: String? = nil) {
        guard let edition = edition ?? offer(for: comic)?.original else {
            screen.read(comic, from: place, open: open)
            return
        }
        let link = comic.link.appending(queryItems: [URLQueryItem(name: "lang", value: edition)])
        screen.read(comic, from: place) { _ in open(link) }
    }

    private func lookAhead() {
        following = isRead ? comic.flatMap { NextIssue.following($0, in: store.catalog, filter: filter) } : nil
    }

    /// The issue to read now that this one was read to its end; nil once it was begun, too.
    private func nextIssue(after comic: LibraryComic) -> (comic: LibraryComic, title: String)? {
        guard isRead, savedPage(in: comic) == nil, let next = following?.comic, let number = following?.issue,
              filter.includes(next), !HiddenComicsStore.shared.isHidden(next.id),
              NextIssue.isNew(next, reading: store.reading, finishedAt: store.finishedAt) else { return nil }
        return (next, ComicPageFacts.readTitle(issue: number))
    }

    /// Its cover is not on this page, so the reader does not come out of this one's.
    private func readNext(_ comic: LibraryComic) {
        screen.read(comic, from: nil, open: open)
    }

    /// Read across the page, and under it two halves: Read to me and Keep offline. Another edition stands beside Read
    /// where the row has room for two; at larger text it comes under the others, so none of them moves when it does.
    /// After an issue that was read, the next one takes Read's place and Read again is the other half of the row.
    private func controls(_ comic: LibraryComic, _ layout: ComicPageMetrics) -> some View {
        let savedPage = savedPage(in: comic)
        let offer = offer(for: comic)
        let next = nextIssue(after: comic)
        let hasRoomForEdition = next == nil && !typeSize.stacksComicControls
        return VStack(alignment: .leading, spacing: 10) {
            if let savedPage {
                progress(in: comic, page: savedPage)
            } else if isRead {
                readNote
                    .frame(maxWidth: .infinity, alignment: layout.isCentred ? .center : .leading)
            }
            ComicPageRow {
                if let next {
                    nextIssueButton(next.comic, title: next.title)
                    readAgainButton(comic)
                } else {
                    readButton(comic, savedPage: savedPage)
                }
                if let offer, hasRoomForEdition { editionButton(comic, offer) }
            }
            .onGeometryChange(for: Bool.self) { row in
                row.frame(in: .named(ComicPageScroll.space)).maxY < 0
            } action: { isGone in
                readIsGone = isGone
            }
            ComicPageRow {
                // Only a comic that is known to have no words goes without it.
                if details?.readsAloud != false { readToMeButton(comic) }
                KeepOfflineControl(comic: comic)
            }
            if let offer, !hasRoomForEdition { editionButton(comic, offer) }
            KeepOfflineLine(comic: comic)
            if savedPage != nil { startOverButton(comic, layout) }
        }
    }

    /// How far the person is. The button under it names the page.
    @ViewBuilder
    private func progress(in comic: LibraryComic, page: Int) -> some View {
        // The Library's card can still count the pages from before the comic grew.
        let pages = [comic.pages, details?.pages].compactMap { $0 }.first { $0 > page }
        if pages != nil || isWaiting {
            VStack(alignment: .leading, spacing: 6) {
                LibraryProgress(fraction: pages.map { min(1, Double(page) / Double(max(1, $0))) } ?? 0)
                Text(pages.map { ComicPageFacts.left(from: page, of: $0) } ?? " ")
                    .font(.footnote)
                    .foregroundStyle(DSColor.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .opacity(pages == nil ? 0 : 1)
            .accessibilityHidden(pages == nil)
        }
    }

    /// In the place of the progress bar, for a comic with nothing left to read. The button under it starts it again.
    private var readNote: some View {
        (Text(Image(systemName: "checkmark.circle")) + Text("\u{00A0}You’ve read this"))
            .font(.footnote.weight(.semibold))
            .foregroundStyle(DSColor.ink)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityLabel("You’ve read this")
            .accessibilityIdentifier("comic.isRead")
    }

    private func readButton(_ comic: LibraryComic, savedPage: Int?) -> some View {
        let title = ComicPageFacts.readTitle(savedPage: savedPage, isRead: isRead)
        return Button { read(comic) } label: {
            LibraryPrimaryLabel(title: title, systemImage: "book", fillsWidth: true)
        }
        .buttonStyle(.plain)
        .accessibilityHint("Opens the reader.")
        .accessibilityInputLabels([title, "Read", "Continue"])
        .accessibilityIdentifier("comic.read")
    }

    /// Without a symbol its words stay on one line in half of an iPhone's width.
    private func nextIssueButton(_ comic: LibraryComic, title: String) -> some View {
        Button { readNext(comic) } label: {
            LibraryPrimaryLabel(title: title, fillsWidth: true)
        }
        .buttonStyle(.plain)
        .accessibilityHint("Opens the reader.")
        .accessibilityInputLabels([title, "Read next issue"])
        .accessibilityIdentifier("comic.readNext")
    }

    private func readAgainButton(_ comic: LibraryComic) -> some View {
        Button { read(comic) } label: {
            ComicPageButtonLabel(title: ComicPageFacts.readTitle(savedPage: nil, isRead: true)) {
                Image(systemName: "book")
            }
        }
        .buttonStyle(.plain)
        .accessibilityHint("Opens the reader.")
        .accessibilityIdentifier("comic.read")
    }

    private func editionButton(_ comic: LibraryComic, _ offer: EditionOffer) -> some View {
        Button { read(comic, in: offer.edition) } label: {
            ComicPageButtonLabel(title: "Read in " + ReaderEditionMenu.name(of: offer.edition)) {
                Image(systemName: "globe")
            }
        }
        .buttonStyle(.plain)
        .accessibilityHint("Opens the reader.")
        .accessibilityIdentifier("comic.readEdition")
    }

    private func readToMeButton(_ comic: LibraryComic) -> some View {
        Button {
            read(comic)
            ReadToMeRequest.shared.ask(for: comic.id, in: presentations)
        } label: {
            ComicPageButtonLabel(title: "Read to me") { Image(systemName: "speaker.wave.2.fill") }
        }
        .buttonStyle(.plain)
        .accessibilityHint("Opens the reader and reads the comic aloud.")
        .accessibilityInputLabels(["Read to me", "Read aloud"])
        .accessibilityAddTraits(.startsMediaSession)
        .accessibilityIdentifier("comic.readToMe")
    }

    private func startOverButton(_ comic: LibraryComic, _ layout: ComicPageMetrics) -> some View {
        Button { screen.read(comic, from: place, startingOver: true, open: open) } label: {
            Label("Start over", systemImage: "arrow.counterclockwise")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(DSColor.ink)
                .frame(maxWidth: .infinity, minHeight: 48, alignment: typeSize.isAccessibilitySize ? .leading : .center)
                .contentShape([.interaction, .hoverEffect], RoundedRectangle(cornerRadius: 10, style: .continuous))
                .hoverEffect(.highlight)
        }
        .buttonStyle(.plain)
        .accessibilityHint("Opens the comic at its cover.")
        .accessibilityIdentifier("comic.startOver")
    }

    // MARK: Look inside

    @ViewBuilder
    private func lookInside(_ comic: LibraryComic, _ library: LibraryMetrics, height: CGFloat) -> some View {
        let connection = ReadingConnection.now
        if let details, !isGone {
            let copy = OfflineLibrary.shared.shelf[comic.id]
            let pages = LookInside.shown(details.lookInside, on: connection) {
                copy?.holds($0) == true || HeldComics.shared.look(of: $0) != nil
            }
            if !pages.isEmpty {
                LookInsideRow(pages: pages,
                              shape: details.pageShape ?? (comic.isOriginal && comic.isLandscape ? 1.5 : 2.0 / 3.0),
                              metrics: library, viewport: height,
                              round: pictureRound + store.coverRound + store.answers) { page in
                    screen.look(into: comic, at: page.number, from: place, open: open)
                }
            }
        } else if isWaiting, LookInside.holdsPlace(pages: comic.pages, on: connection) {
            LookInsideRow.place(metrics: library)
        }
    }

    // MARK: Facts

    private func facts(_ comic: LibraryComic) -> some View {
        let rows = ComicPageFacts.rows(comic, pages: comic.pages ?? details?.pages, languages: details?.languages,
                                       readsRightToLeft: comic.readsRightToLeft || details?.readsRightToLeft == true,
                                       isWaiting: isWaiting)
        return VStack(alignment: .leading, spacing: 0) {
            ForEach(rows) { row in
                fact(row.name, Text(row.value ?? " "))
                    // Its place is held until the comic has answered.
                    .opacity(row.value == nil ? 0 : 1)
                    .accessibilityElement(children: .combine)
                    .accessibilityHidden(row.value == nil)
            }
            if let place = details?.series, place.id != seriesUnderTitle?.id {
                let row = ComicPageFacts.row(place)
                SeriesLink(series: place.id, filter: filter, spoken: row.name + ", " + place.spoken,
                           isCollection: place.isCollection) { leads in
                    fact(row.name, seriesWords(place, leads: leads))
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                }
                .accessibilityInputLabels([row.name, place.line, place.title])
                .accessibilityIdentifier("comic.seriesFact")
            }
        }
    }

    private func fact(_ name: String, _ value: Text) -> some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 2))
            : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 16))
        return VStack(alignment: .leading, spacing: 0) {
            Divider().overlay(DSColor.controlEdge.opacity(0.5))
            layout {
                Text(name)
                    .foregroundStyle(DSColor.muted)
                    .frame(minWidth: 96, alignment: .leading)
                value
                    .foregroundStyle(DSColor.ink)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .font(.subheadline)
            .padding(.vertical, 10)
        }
    }

    private func unavailable(_ problem: PublishedComicError) -> some View {
        ContentUnavailableView {
            Label(problem.closesComic ? "This comic isn’t available any more." : "This comic couldn’t load.",
                  systemImage: "book.closed")
        } actions: {
            if !problem.closesComic {
                Button {
                    self.problem = nil
                    attempt += 1
                } label: {
                    LibrarySecondaryLabel(title: "Try again", systemImage: nil)
                }
                .buttonStyle(.plain)
            }
        }
        .frame(maxWidth: .infinity)
    }
}

/// A page whose comic the Library does not know waits for the comic itself. A quick answer shows no sign of it.
private struct ComicPageWait: View {
    @State private var isLate = false

    var body: some View {
        ProgressView("Opening the comic…")
            .frame(maxWidth: .infinity, minHeight: 240)
            .opacity(isLate ? 1 : 0)
            .task {
                try? await Task.sleep(for: .milliseconds(400))
                if !Task.isCancelled { isLate = true }
            }
    }
}
