import Combine
import SwiftUI
import UIKit

/// The open book: the pager on the whole screen, the bottom bar over it and the transcript beside it where there is
/// room. Kit/Reading decides which pages make a leaf and where they sit (`ReaderLeaves`, `ComicReadingArea`), which
/// pages are kept decoded (`PagePrefetchWindow`) and how a turn looks (`PageTurnRendering`); `ReaderPager` turns them.
/// A vertical comic is one column instead (`isColumn`), which `ReaderColumn` scrolls.
/// The page never moves when the bars come and go: it is laid out in the window's own safe area. When they never go
/// (`barsHaveRoom`) it is laid out between them, so nothing on it stays covered.
///
/// Read to me gets one `ReadToMeContext` (the book, the pages, the current page, the edition and a way to turn the
/// page); its player, control and lifetime are in `ReadToMeBar`.
@MainActor
struct ReaderPages: View {
    let book: PublishedBook
    let facts: ReaderBookFacts
    /// Nil for the person's own comic, which has no page to share.
    let shareURL: URL?
    let pages: [PublishedBookPage]
    let position: ReaderPosition
    /// What brought the reader to `position`.
    let turnedBy: ReaderTurnSource
    let language: String
    let images: ReaderPageImages
    let connection: ReadingConnection
    /// How often there were new links to the pictures of the person's own comic since it opened.
    let renewals: Int
    let nextStory: ReaderNextStory
    let palette: ReaderPalette
    let colorScheme: ColorScheme
    /// No sheet covers the pages.
    let isReading: Bool
    let showsChrome: Bool
    /// The comic's id, when reading it leaves a place on this device.
    let keptComic: String?
    /// Opened from Look inside, and no page turned yet.
    let isGlancing: Bool
    /// The bars never hide, for VoiceOver or Switch Control, and every comic is turned page by page.
    let barsStay: Bool
    /// The person wants the buttons to stay. Everything else is as without it: a vertical comic is one column.
    let keepsButtons: Bool
    let transcriptPlace: TranscriptPlace
    /// The person has the transcript open, also while it steps aside for the End card or another sheet.
    @Binding var showsTranscript: Bool
    let transcriptGivesWay: TranscriptGivesWay
    /// The End card is there, and in a column lies still.
    @Binding var endCardStands: Bool
    /// This comic, just after it was hidden, while Undo is offered.
    @Binding var justHidden: HiddenComics.Entry?
    /// Chosen in the list of pages: the reader goes there, and it is nil again.
    @Binding var chosenPage: Int?

    let move: (ReaderPosition, ReaderTurnSource) -> Void
    /// Remembers where the reader is and what is kept of it. The answer puts all of it back.
    let rememberPlace: () -> () -> Void
    let toggleChrome: () -> Void
    /// Read to me has come on or gone.
    let readingChanged: (_ isOn: Bool, _ isPlaying: Bool) -> Void
    /// The last page is on screen beside the one whose place is kept.
    let sawLastPage: () -> Void
    /// The transcript's sheet goes, swiped down or because it steps aside: SwiftUI says so in the same way.
    let closesTranscriptSheet: () -> Void
    /// It has gone, so another may come.
    let transcriptClosed: () -> Void
    let choosePage: () -> Void
    let openOriginal: (PublishedBookPage) -> Void
    let openWeb: (PublishedBookPage) -> Void
    let openNext: (LibraryComic, _ aloud: Bool) -> Void
    /// The Studio, for the person's own comic, which has no page on the web; nil for a published one.
    let openStudio: (() -> Void)?
    let goToLibrary: () -> Void
    let startLikeThis: (() -> Void)?
    let close: () -> Void

    @State private var usesSpreads = false
    /// The room a page's letters are drawn for: one side of a spread where the book has them, so they are not drawn again
    /// for a page that stands alone. It stays the same when the bars come and go.
    @State private var pageRoom = CGSize.zero
    @State private var insets = EdgeInsets()
    @State private var size = CGSize.zero
    @State private var controlsHeight: CGFloat = 0
    @State private var isZoomed = false
    /// Read to me's bar shows under the pages.
    @State private var hasReadToMeBar = false
    /// Its voice has begun, and plays or is paused.
    @State private var isReadingAloud = false
    /// The panel that shows closer: the tour's, or the one VoiceOver has asked for.
    @State private var panelAskedFor: ReaderPanelPlace?
    /// A double tap has brought a panel closer, and taps at the side go on from there.
    @State private var tour: PanelTour?
    /// How the pages lie on the screen, for the panels a tour comes to.
    @State private var laidOut: ReaderLeafLayout?
    /// The voice brought the End card, so there it offers to read on.
    @State private var endedByVoice = false
    @State private var noteHeight: CGFloat = 0
    @State private var movingForward = true
    @State private var paperCommits = 0
    @State private var tips = ReaderTips()
    /// The way back that is offered after a jump.
    @State private var offered: WayBack?
    /// How far down the page the way back has led. It counts while nothing else has turned a page.
    @State private var wentBackTo: ColumnPlan.Spot?
    @State private var hand = ReaderColumnHand()
    /// The pages of a column that show, once it has said so.
    @State private var inSight: Range<Int>?
    /// Where a column lay still last, and how often the person's hand has brought it to rest.
    @State private var rest: ColumnPlan.Rest?
    @State private var restsByHand = 0
    /// How high the transcript's sheet stands. It keeps that while it steps aside.
    @State private var transcriptDetent = PresentationDetent.medium
    /// How often the transcript has changed its place: a sheet, beside the page or under it.
    @State private var transcriptMoves = 0
    @State private var isLowPower = ProcessInfo.processInfo.isLowPowerModeEnabled
    @AppStorage(ReaderPreferenceKey.pageTurn) private var pageTurn = ""
    @Environment(\.publicationContent) private var content
    @Environment(\.horizontalSizeClass) private var widthClass
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.displayScale) private var displayScale
    @Environment(\.verticalSizeClass) private var heightClass
    @Environment(\.readerScreenLight) private var light
    @ScaledMetric(relativeTo: .body) private var minimumWidth: CGFloat = 244
    @ScaledMetric(relativeTo: .callout) private var captionLine: CGFloat = 21

    /// How much of the height the transcript has under the page.
    private static let transcriptShare: CGFloat = 0.4
    /// Beside the page, and never more than half of a phone on its side.
    private var transcriptWidth: CGFloat { size.width > 0 ? min(340, size.width / 2) : 340 }

    private var leaves: ReaderLeaves { ReaderLeaves(pageCount: pages.count, usesSpreads: usesSpreads, alone: book.pagesAlone) }
    private var visible: Range<Int> { leaves.pages(at: leaves.index(of: position)) }

    /// A vertical comic is read as one column. With VoiceOver or Switch Control it is turned page by page like any other:
    /// a column would be one element without an end.
    private var isColumn: Bool { ReadingManner(kind: book.kind, turnsOneByOne: barsStay) == .column }

    /// The bars never go, so the pages have the room between them.
    private var barsHaveRoom: Bool { barsStay || keepsButtons }

    /// All the pages on the screen. A column shows the ends of others beside the page being read.
    private var shown: Range<Int> {
        guard isColumn, let inSight else { return visible }
        let pages = inSight.clamped(to: pages.indices)
        // It is on its way to a page that was asked for.
        return position.isAtEnd || pages.contains(position.page) ? pages : visible
    }

    private var rendering: PageTurnRendering {
        let style = PageTurnStyle.resolved(readerPick: PageTurnStyle(rawValue: pageTurn), creator: facts.creatorTurn)
        return PageTurnRendering(style: style, reduceMotion: reduceMotion, lowPower: isLowPower)
    }

    /// Read to me's bar goes on under a transcript beside the page, where the row does not.
    private var rowJoinsPlayer: Bool { hasReadToMeBar && showsChrome && !isTranscriptBeside }

    private var isEndCardStanding: Bool {
        TranscriptStanding.endCardStands(endCardStands, at: position, rest: isColumn ? rest : nil)
    }

    private var showsTranscriptNow: Bool {
        TranscriptStanding(isOpen: showsTranscript, place: transcriptPlace, isAtEnd: isEndCardStanding,
                           givesWay: transcriptGivesWay).shows
    }

    private var isTranscriptBeside: Bool { showsTranscriptNow && transcriptPlace == .beside }
    private var isTranscriptBelow: Bool { showsTranscriptNow && transcriptPlace == .below && !leavesOutTranscript }

    /// How much of a column the transcript's sheet covers at half its height. It counts for steps and for the panel being
    /// read, never for the size of a page. By its height as it is and not as it is dragged, or the pages would follow it.
    private func sheetCovers(_ height: CGFloat) -> CGFloat {
        isColumn && transcriptPlace == .sheet && showsTranscriptNow && transcriptDetent == .medium
            && heightClass != .compact ? height / 2 : 0
    }

    /// At the accessibility sizes Read to me's bar, the transcript under the page and the bottom bar would fill a phone
    /// and leave the page none of it. The bar shows the line being read, so the transcript waits until it closes.
    private var leavesOutTranscript: Bool {
        hasReadToMeBar && transcriptPlace == .below && typeSize.isAccessibilitySize
    }

    /// A sheet that goes because the words have moved beside the page or under it says so once it has gone, a moment later
    /// and by what was true while it stood. Nobody has closed the transcript then.
    private var transcriptSheet: Binding<Bool> {
        let moves = transcriptMoves
        return Binding(get: { showsTranscriptNow && transcriptPlace == .sheet },
                       set: { if !$0, moves == transcriptMoves { closesTranscriptSheet() } })
    }

    /// In parts that keep their order: as one expression this is more than the compiler solves in the time it has.
    var body: some View {
        let readToMe = self.readToMe
        followsDevice(keepsPagesReady(followsPlace(
            arranged(with: readToMe)
                .onChange(of: isEndCardStanding, initial: true) { _, stands in endCardStands = stands }
                .onChange(of: showsTranscript) { _, isOpen in
                    // Opened again, it starts at half the height.
                    if !isOpen { transcriptDetent = .medium }
                }
                .dsHaptic(.paperTurnCommitted, trigger: paperCommits)
                .readToMeLifecycle(readToMe, palette: palette, joinsRow: rowJoinsPlayer) { showsBar, hasBegun, isPlaying in
                    hasReadToMeBar = showsBar
                    isReadingAloud = hasBegun
                    if hasBegun { endTour() }
                    readingChanged(showsBar, isPlaying)
                }
        )))
    }

    private var readToMe: ReadToMeContext {
        // Read to me turns pages through the reader's own page selection, as the Next button does.
        ReadToMeContext(book: book, pages: pages, index: position.page, language: language,
                        isReading: isReading && !position.isAtEnd,
                        turn: { page in turn(to: page, by: .narration) },
                        creator: facts.creator, keptComic: keptComic,
                        finished: { finishReading() }, isAtEnd: position.isAtEnd, ready: ready,
                        turnedBy: turnedBy, column: isColumn ? readToMeColumn : nil)
    }

    /// The page, the bars over it and the transcript beside or under it.
    private func arranged(with readToMe: ReadToMeContext) -> some View {
        let arrangement = transcriptPlace == .beside ? AnyLayout(HStackLayout(spacing: 0))
            : AnyLayout(VStackLayout(spacing: 0))
        return arrangement {
            ZStack(alignment: .bottom) {
                // What the bars take is asked for out here: a view that ignores the safe area is told of none.
                GeometryReader { place in
                    GeometryReader { geometry in surface(geometry, bars: place.safeAreaInsets) }
                        .ignoresSafeArea()
                }
                // The keyboard of a sheet over the reader takes nothing from the page.
                .ignoresSafeArea(.keyboard)
                if showsChrome {
                    VStack(spacing: 0) {
                        VStack(spacing: 0) { note }
                            .animation(noteMotion, value: offered == nil)
                        ReaderPageControls(book: book, pages: pages, position: position, leaves: leaves, images: images,
                                           palette: palette, readToMe: readToMe, joinsPlayer: rowJoinsPlayer,
                                           keepsButtons: keepsButtons,
                                           turn: { turn(forward: $0, by: .controls) },
                                           select: { select($0, by: .controls) },
                                           choosePage: {
                                               endTour()
                                               choosePage()
                                           },
                                           // One that has stepped aside is on its way back: asked for then, it stays open.
                                           showTranscript: leavesOutTranscript ? nil
                                               : { showsTranscript = !showsTranscriptNow },
                                           close: close)
                            // Without the tip, which comes and goes: the page never moves for it.
                            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { controlsHeight = $0 }
                    }
                    .transition(.opacity)
                }
            }
            if isTranscriptBeside {
                transcript
                    .frame(width: transcriptWidth)
                    .background(DSColor.paper, ignoresSafeAreaEdges: .all)
                    .overlay(alignment: .leading) { Divider().ignoresSafeArea() }
            } else if isTranscriptBelow {
                transcript
                    .containerRelativeFrame(.vertical) { height, _ in height * Self.transcriptShare }
                    .background(DSColor.paper, ignoresSafeAreaEdges: .all)
                    .overlay(alignment: .top) { Divider() }
            }
        }
        .background(palette.paper, ignoresSafeAreaEdges: .all)
        .onGeometryChange(for: CGSize.self) { $0.size } action: { size = $0 }
        .background { WindowInsetsReader(insets: $insets).allowsHitTesting(false) }
        .background {
            ReaderKeyboard(rightToLeft: book.isRightToLeft, scrolls: isColumn) { perform($0, byPanel: $1) }
                .disabled(!isReading)
        }
        .focusedSceneValue(\.wholePageCommand, tour != nil && panelAskedFor != nil && isReading
                           ? ScreenCommand { endTour() } : nil)
        .onChange(of: transcriptPlace) { transcriptMoves += 1 }
        .sheet(isPresented: transcriptSheet, onDismiss: transcriptClosed) {
            transcript
                .presentationDetents([.medium, .large], selection: $transcriptDetent)
                .presentationBackgroundInteraction(.enabled(upThrough: .medium))
        }
    }

    /// What a change of the page, or of the pages, asks for.
    private func followsPlace(_ view: some View) -> some View {
        view
            .onChange(of: position) {
                // The tour goes on where it has turned the page itself.
                if let tour, visible.contains(tour.stop.page) { return }
                showWholePage()
            }
            .onChange(of: tourLeaf) { refitTour() }
            .onChange(of: isColumn) {
                // The page is whole again on the other surface.
                showWholePage()
                isZoomed = false
                inSight = nil
                rest = nil
            }
            .onChange(of: chosenPage) { _, page in
                guard let page else { return }
                chosenPage = nil
                if pages.indices.contains(page) { select(page, by: .controls) }
            }
            .onChange(of: language) { offered = nil }
            // The comic has changed since: its pages may be others.
            .onChange(of: pages.map(\.id)) { offered = nil }
    }

    /// What is fetched and offered while a page is read.
    private func keepsPagesReady(_ view: some View) -> some View {
        view
            .onChange(of: preparation, initial: true) { _, wanted in prepare(wanted) }
            .keepsAhead(pages, at: position, showing: visible, images: images, connection: connection, isLowPower: isLowPower,
                        comic: keptComic, isGlancing: isGlancing, isReadingAloud: isReadingAloud)
            .task(id: letsTipShow ? position : nil) {
                guard letsTipShow else { return tips.putAway() }
                // The comic first: a tip comes only once the reader has stayed on a page for a while.
                guard tips.isDue, (try? await Task.sleep(for: .seconds(1.5))) != nil else { return }
                tips.offer()
            }
            .task(id: nextStory.offer?.comic) {
                // The End card arrives with the cover on it.
                guard let comic = nextStory.offer?.comic, size.width > 0 else { return }
                _ = await CoverImageLoader.shared.image(for: CoverRequest(
                    comic: comic, longEdge: ReaderEndCard.longEdge(of: comic, on: size), displayScale: displayScale))
            }
            .onChange(of: position.isAtEnd) { _, isAtEnd in
                if !isAtEnd { endedByVoice = false }
            }
            .onChange(of: placeBesideLastPage, initial: true) { _, place in
                if place != nil { sawLastPage() }
            }
    }

    /// The connection, the links to the pictures, Low Power Mode and memory.
    private func followsDevice(_ view: some View) -> some View {
        view
            .onChange(of: connection) { old, new in
                guard old == .offline && new != .offline else { return }
                // The pages are asked for in the files this connection gets.
                prepare(preparation)
                images.retryMissing()
            }
            .onChange(of: renewals) {
                // A page that was to be ready could not come with the old links. The next turn would wait for it again.
                let wanted = preparation
                for picture in wanted.decoded where wanted.mayFetch.contains(picture) && images.page(picture).problem != nil {
                    images.retry(picture)
                }
                images.resume()
            }
            .onReceive(NotificationCenter.default.publisher(for: .NSProcessInfoPowerStateDidChange)
                .receive(on: DispatchQueue.main)) { _ in
                isLowPower = ProcessInfo.processInfo.isLowPowerModeEnabled
            }
            .onReceive(NotificationCenter.default.publisher(for: UIApplication.didReceiveMemoryWarningNotification)) { _ in
                images.trim()
                content.noticed(.isShortOfMemory)
            }
    }

    private var transcript: some View {
        ReaderTranscriptPanel(pages: visible.isEmpty ? [pages[position.page]] : visible.map { pages[$0] },
                              language: language,
                              turns: TranscriptTurns(previous: turning(forward: false), next: turning(forward: true),
                                                     isRightToLeft: book.isRightToLeft),
                              close: { showsTranscript = false })
    }

    private func turning(forward: Bool) -> (() -> Void)? {
        leaves.turning(forward: forward, from: position) == nil ? nil : { turn(forward: forward, by: .controls) }
    }

    /// Whether Read to me's bar opens with the comic, by all the reader knows of it.
    private var ready: ReadyReading? {
        // Decided once, so not before there is a screen to go by.
        guard let laidOut, laidOut.surface.width > 0, laidOut.surface.height > 0 else { return nil }
        let bar = ReadToMePlayerBar.height(line: captionLine, isAccessibilitySize: typeSize.isAccessibilitySize,
                                           isCompact: heightClass == .compact)
        // At the accessibility sizes a phone has no room for the bar and the transcript under the page together.
        // It takes nothing from the width of a column.
        let hasRoom = transcriptPlace != .below && (isColumn || ReadyReading.leavesRoom(
            width: laidOut.alone.width, height: laidOut.alone.height, bar: Double(bar),
            pageAspect: images.pageAspect ?? 2.0 / 3.0))
        return ReadyReading(isMeantForIt: book.opensReadAloud, hasWords: pages.contains(where: \.hasWordsToRead),
                            usesVoiceOverOrSwitchControl: barsStay, isGlance: isGlancing, hasRoom: hasRoom)
    }

    private var hidden: HiddenComics.Entry? {
        justHidden.flatMap { HiddenComicsStore.shared.isHidden($0.id) ? $0 : nil }
    }

    /// The one thing that stands on top of the bottom bar.
    @ViewBuilder
    private var note: some View {
        switch ReaderNote(isHidden: hidden != nil, hasWayBack: offered != nil, hasTip: tips.shown != nil) {
        case .hidden:
            if let hidden {
                HiddenComicNotice(comic: hidden) { withAnimation(noteMotion) { justHidden = nil } }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 12)
                    .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { noteHeight = $0 }
                    .transition(.opacity)
            }
        case .wayBack:
            if let offered, pages.indices.contains(offered.place.page) {
                let page = pages[offered.place.page]
                ReaderWayBack(words: WayBack.words(number: page.number,
                                                   title: page.isRecap || page.isCast ? page.readerLabel : nil,
                                                   isAtEnd: offered.place.isAtEnd),
                              palette: palette) { goBack(by: offered) }
            }
        case .tip, nil:
            ReaderTipPlace(tips: tips, isColumn: isColumn, palette: palette)
        }
    }

    private var noteMotion: Animation? { reduceMotion ? nil : .easeInOut(duration: 0.2) }

    /// The place kept while the last page shows beside it; it changes whenever that place is kept again.
    private var placeBesideLastPage: String? {
        let last = pages.count - 1
        return position.page < last && visible.contains(last) ? "\(language) \(position.page)" : nil
    }

    // MARK: The surface

    private func surface(_ geometry: GeometryProxy, bars: EdgeInsets) -> some View {
        let layout = layout(in: geometry, bars: bars)
        let leaves = ReaderLeaves(pageCount: pages.count, usesSpreads: layout.regions.hasSpread, alone: book.pagesAlone)
        let actions = ReaderPageActions(
            turn: { turn(forward: $0, by: .controls) },
            tap: { tapped($0) },
            showTranscript: { showsTranscript = true },
            openOriginal: openOriginal,
            openWeb: openWeb,
            openStudio: openStudio,
            retry: {
                content.noticed(.asksForPage)
                images.retry($0)
            },
            panel: panelAskedFor,
            zoomToPanel: { zoomToPanel(of: $0) },
            showWholePage: {
                showWholePage()
                UIAccessibility.post(notification: .announcement, argument: "Whole page")
            }
        )
        return Group {
            // The one place where the two part. No other comic runs any of the column.
            if isColumn {
                column(leaves: leaves, layout: layout, actions: actions)
            } else {
                pager(leaves: leaves, layout: layout, actions: actions)
            }
        }
        // By the page, not the leaf: opening the fold makes leaves of two pages, which gives the same page another leaf.
        .foldPageTurning(page: position.isAtEnd ? pages.count : position.page,
                         canAdvance: leaves.turning(forward: true, from: position) != nil,
                         isReading: isReading && !isZoomed, showsOption: false) {
            turn(forward: true, by: .fold)
        }
        .onChange(of: layout.regions.hasSpread, initial: true) { _, spread in usesSpreads = spread }
        .onChange(of: layout.letterRoom, initial: true) { _, room in pageRoom = room }
        .onChange(of: layout, initial: true) { _, layout in laidOut = layout }
    }

    private func pager(leaves: ReaderLeaves, layout: ReaderLeafLayout, actions: ReaderPageActions) -> ReaderPager {
        ReaderPager(
            leaves: leaves, index: leaves.index(of: position), position: position, rendering: rendering,
            rightToLeft: book.isRightToLeft,
            colorScheme: colorScheme, paper: palette.surround,
            leaf: { leaf(at: $0, in: leaves, layout: layout, actions: actions) },
            hasControls: { leaf in
                let visible = leaves.pages(at: leaf)
                return visible.isEmpty || visible.contains { pages[$0].hasReaderControls(images: images) }
            },
            isReady: { leaf in leaves.pages(at: leaf).allSatisfy { isReady(pages[$0]) } },
            onTurn: { leaf, source in
                if let target = leaves.position(at: leaf, from: position) { go(to: target, by: source) }
            },
            onRotor: { go(to: $0, by: .rotor) },
            nameOfPage: { pages[$0].artworkIdentifier },
            onMiddleTap: { tappedMiddle() },
            doubleTap: { doubleTap(at: $0) },
            onDoubleTap: { double in
                guard case .panel(let stop) = double else { return showWholePage() }
                content.noticed(.asksForPage)
                show(PanelTour(stop: stop))
            },
            onSideTap: { forward in
                guard tour != nil else { return false }
                step(forward: forward, by: .edgeTap)
                return true
            },
            wayBack: { wayBack(to: $0) },
            onZoomChange: { zoomed in
                // Before the page is asked for in its full file.
                if zoomed { content.noticed(.asksForPage) }
                isZoomed = zoomed
                // The person has taken the page into their own hands, and it stays where they put it.
                if zoomed { endTour() }
            },
            onPaperCommit: { paperCommits += 1 },
            onEscape: close
        )
    }

    private func column(leaves: ReaderLeaves, layout: ReaderLeafLayout, actions: ReaderPageActions) -> ReaderColumn {
        let screen = ColumnPlan.Screen(width: Double(layout.surface.width), height: Double(layout.surface.height),
                                       top: Double(layout.area.minY), left: Double(layout.area.minX),
                                       room: Double(layout.area.width), scale: Double(displayScale))
        return ReaderColumn(
            pages: pages.map(\.id), shapes: pages.map { page in page.picture.flatMap { images.shapes[$0] } },
            position: position, spot: wentBackNow, screen: screen,
            // A bar that stays covers the foot of the screen as well.
            covered: Double(max(0, max(layout.surface.height - layout.area.maxY, sheetCovers(layout.surface.height))
                                - (barsHaveRoom ? 0 : insets.bottom))),
            colorScheme: colorScheme, paper: palette.surround, hand: hand,
            hidesBars: showsChrome && !barsHaveRoom && !position.isAtEnd,
            page: { index, needs in
                AnyView(ReaderColumnPage(page: pages[index], layout: layout, left: screen.left, width: screen.columnWidth,
                                         images: images, palette: palette, lastNumber: pages.last?.number ?? 0,
                                         actions: actions, needs: needs))
            },
            end: { leaf(at: leaves.count - 1, in: leaves, layout: layout, actions: actions) },
            hasControls: { pages[$0].hasReaderControls(images: images) },
            onPage: { target, source in
                // Not through `go`, which knows the position of the last update: the finger may have been on two pages since.
                movingForward = target.isAtEnd || target.page > position.page
                pass(to: target, by: source)
            },
            onRest: { place, isByHand in
                rest = place
                guard isByHand else { return }
                restsByHand += 1
                // Scrolling with a trackpad is no touch.
                light?.sign()
            },
            onSight: { pages in
                if let inSight, pages != inSight { movingForward = pages.lowerBound >= inSight.lowerBound }
                inSight = pages
            },
            onScroll: toggleChrome,
            onMiddleTap: { tappedMiddle() },
            onDoubleTap: { tips.learned(.doubleTap) },
            wayBack: { wayBack(to: $0) },
            onZoomChange: { zoomed in
                if zoomed { content.noticed(.asksForPage) }
                isZoomed = zoomed
            }
        )
    }

    /// What Read to me needs to know of the column: the voice keeps its line while its page is in sight, and a reading
    /// begins where the person looks.
    private var readToMeColumn: ReadToMeColumn {
        ReadToMeColumn(place: { hand.place }, rest: rest, restsByHand: restsByHand,
                       wentBackTo: wentBackNow) { spot, script in
            guard !spot.position.isAtEnd, pages.indices.contains(spot.position.page) else { return nil }
            let places = images.places(of: pages[spot.position.page])
            return script.line(of: spot.position.page, above: spot.above) { places.start(of: $0, in: script) }?.id
        }
    }

    private var wentBackNow: ColumnPlan.Spot? { turnedBy == .wayBack ? wentBackTo : nil }

    /// `bars` is the safe area the reader stands in: the navigation bar and Read to me's bar are part of it.
    private func layout(in geometry: GeometryProxy, bars: EdgeInsets) -> ReaderLeafLayout {
        let size = geometry.size
        // With the transcript open the page ends at its panel, not at the edge of the screen.
        let trailing = isTranscriptBeside ? 0 : insets.trailing
        // The navigation bar and the bottom bar take their room from the page only when they never hide.
        let top = barsHaveRoom ? max(insets.top, bars.top) : insets.top
        // Read to me's bar takes its room from the page, so it never covers the art.
        let player = isTranscriptBelow ? 0 : max(0, bars.bottom - insets.bottom)
        let bottom = (isTranscriptBelow ? 0 : insets.bottom) + player + (barsHaveRoom ? controlsHeight : 0)
        let area = CGRect(x: insets.leading, y: top,
                          width: max(1, size.width - insets.leading - trailing),
                          height: max(1, size.height - top - bottom))
        let fold = activeDivision(in: geometry)?.offsetBy(dx: -area.minX, dy: -area.minY)
        let manner = PageManner(kind: book.kind)
        // Whether pages stand side by side, whether one scrolls and what its letters are drawn for is decided as if that
        // bar were away, because it comes and goes.
        let height = area.height + player
        let fits = fold != nil ? widthClass != .compact : SpreadReadability.prefersSpread(
            width: Double(area.width), height: Double(height), pageAspect: images.pageAspect ?? 2.0 / 3.0,
            minimumPageWidth: Double(minimumWidth))
        func regions(height: CGFloat) -> ComicReadingArea {
            ComicReadingArea(size: CGSize(width: area.width, height: height), division: fold, minimumPageWidth: minimumWidth,
                             allowsSpreads: manner.pairs && fits && !typeSize.isAccessibilitySize)
        }
        let calm = regions(height: height)
        // Bars that stay have their room from the area already. The others count also while they are hidden, so the
        // panel Read to me has brought closer stays clear of them, and still, when they come back.
        let covered = EdgeInsets(top: area.minY + (barsHaveRoom ? 0 : 52), leading: 0,
                                 bottom: max(size.height - area.maxY + (barsHaveRoom ? 0 : controlsHeight),
                                             sheetCovers(size.height)), trailing: 0)
        // What the page would have without the transcript under it and Read to me's bar.
        let tallest = (isTranscriptBelow ? size.height / (1 - Self.transcriptShare) : size.height)
            - top - insets.bottom - (barsHaveRoom ? controlsHeight : 0)
        let alone = PageRoom(width: Double(calm.single.width),
                             height: Double(calm.single.height + max(0, tallest - height)), manner: manner,
                             isColumn: isColumn)
        // Words in a column scroll out from under the bars by themselves.
        return ReaderLeafLayout(surface: size, area: area, regions: regions(height: area.height),
                                roomAbove: isColumn ? 12 : barsHaveRoom ? 0 : 52,
                                roomBelow: isColumn || barsHaveRoom ? 12 : max(72, controlsHeight + 12), covered: covered,
                                alone: alone, letterRoom: (calm.hasSpread ? calm.leading : calm.single).size)
    }

    private func leaf(at index: Int, in leaves: ReaderLeaves, layout: ReaderLeafLayout,
                      actions: ReaderPageActions) -> AnyView {
        let visible = leaves.pages(at: index)
        guard !visible.isEmpty else {
            return AnyView(ReaderEndCard(title: book.title(in: language), facts: facts, shareURL: shareURL,
                                         words: book.endWords, isOwn: book.own != nil,
                                         next: nextStory, endedByVoice: endedByVoice, layout: layout,
                                         noteHeight: hidden == nil ? 0 : noteHeight, palette: palette,
                                         openNext: openNext, readAgain: { readAgain() },
                                         goToLibrary: goToLibrary, startLikeThis: startLikeThis, close: close)
                // The outer quarters turn here too, so a tap goes back to the last page.
                .contentShape(Rectangle())
                .onTapGesture { point in
                    actions.tap(ReaderTapZone(x: Double(point.x), width: Double(layout.surface.width),
                                              rightToLeft: book.isRightToLeft))
                })
        }
        return AnyView(ReaderLeafView(pages: pages, visible: visible, layout: layout, rightToLeft: book.isRightToLeft,
                                      images: images, palette: palette, lastNumber: pages.last?.number ?? 0,
                                      actions: actions))
    }

    private func isReady(_ page: PublishedBookPage) -> Bool {
        guard let picture = page.picture else { return true }
        return images.page(picture).isSettled
    }

    // MARK: Turning

    private func turn(forward: Bool, by source: ReaderTurnSource) {
        if let target = leaves.turning(forward: forward, from: position) { go(to: target, by: source) }
    }

    private func turn(to page: PublishedBookPage, by source: ReaderTurnSource) {
        if let index = pages.firstIndex(where: { $0.id == page.id }) { select(index, by: source) }
    }

    private func select(_ index: Int, by source: ReaderTurnSource) {
        go(to: ReaderPosition(page: index), by: source)
    }

    private func go(to target: ReaderPosition, by source: ReaderTurnSource) {
        endTour()
        guard target != position else { return }
        movingForward = target.isAtEnd || target.page > position.page
        pass(to: target, by: source)
    }

    /// Every move goes through here, and with it the way back is offered, stays or goes.
    private func pass(to target: ReaderPosition, by source: ReaderTurnSource) {
        // A jump is said before the column moves, so it can still tell where it was. A scroll has moved it already.
        let spot = isColumn && source.canJump ? hand.place : nil
        offered = WayBack.after(offered, from: WayBack(place: spot?.position ?? position, spot: spot), to: target,
                                by: source, in: leaves)
        move(target, source)
    }

    private func goBack(by way: WayBack) {
        wentBackTo = way.spot
        go(to: way.place, by: .wayBack)
        offered = nil
    }

    /// From the End card to the cover. That begins the comic again and is no jump.
    private func readAgain() {
        select(0, by: .controls)
        offered = nil
    }

    /// VoiceOver's Zoom to panel: the page's first panel, then each one after it, then the whole page again.
    private func zoomToPanel(of page: PublishedBookPage) {
        let next = panelAskedFor.flatMap { $0.page == page.id ? $0.index + 1 : nil } ?? 0
        let panels = images.panels(of: page)
        let place = panels.indices.contains(next) ? ReaderPanelPlace(page: page.id, index: next, place: panels[next]) : nil
        if place != nil { content.noticed(.asksForPage) }
        tour = nil
        panelAskedFor = place
        UIAccessibility.post(notification: .announcement,
                             argument: place == nil ? "Whole page" : "Panel \(next + 1) of \(panels.count)")
    }

    /// The voice has read the last line: on to the End card.
    private func finishReading() {
        guard !pages.isEmpty else { return }
        endedByVoice = true
        // Not through `go`: a reading that began on the End card still knows the position of that moment.
        movingForward = true
        pass(to: ReaderPosition(page: pages.count - 1, isAtEnd: true), by: .narration)
    }

    private func perform(_ key: ReaderMove, byPanel: Bool) {
        light?.sign()
        switch key {
        case .next, .previous:
            if byPanel && tour != nil {
                step(forward: key == .next, by: .keyboard)
            } else {
                turn(forward: key == .next, by: .keyboard)
            }
        case .first: select(0, by: .keyboard)
        case .last: select(pages.count - 1, by: .keyboard)
        case .scroll(let step): hand.step(step)
        }
    }

    private func tapped(_ zone: ReaderTapZone) {
        // A zoomed page is being looked at, so no tap on it turns.
        let zone = isZoomed ? .middle : zone
        if zone == .middle {
            tappedMiddle()
        } else if isColumn {
            // Either side goes on: back up is where the thumb scrolls anyway.
            hand.step(.screen)
        } else if tour != nil {
            step(forward: zone == .next, by: .edgeTap)
        } else {
            turn(forward: zone == .next, by: .edgeTap)
        }
    }

    private func tappedMiddle() {
        guard !keepsButtons else { return }
        tips.learned(.middleTap)
        toggleChrome()
    }

    // MARK: From panel to panel

    /// What a double tap does at a place on the page. Read to me leads the view itself, so there it is the page's own
    /// zoom, as it is where the page has no panel.
    private func doubleTap(at spot: ReaderSpot?) -> ReaderDoubleTap {
        if panelAskedFor != nil { return .wholePage }
        guard !isReadingAloud, let spot, let index = visible.first(where: { pages[$0].id == spot.page }),
              case let panels = images.panels(of: pages[index]),
              let panel = PanelTour.panel(at: spot.point, of: panels, art: spot.art) else {
            return .finger(onPanel: false)
        }
        guard let room = panelRoom(of: index, in: visible),
              PanelGuide.comesCloser(panels[panel], on: room) else { return .finger(onPanel: true) }
        return .panel(PanelTour.Stop(page: index, panel: panel, isCloser: true))
    }

    private func show(_ tour: PanelTour) {
        self.tour = tour
        panelAskedFor = panel(at: tour.stop)
        if tour.stop.isCloser { tips.learned(.doubleTap) }
        // In a spread the place goes along to the page being read, so closing the spread stays on it.
        pass(to: ReaderPosition(page: tour.stop.page), by: .panel)
    }

    /// nil where the whole page shows.
    private func panel(at stop: PanelTour.Stop) -> ReaderPanelPlace? {
        let page = pages[stop.page]
        let panels = images.panels(of: page)
        guard stop.isCloser, panels.indices.contains(stop.panel) else { return nil }
        return ReaderPanelPlace(page: page.id, index: stop.panel, place: panels[stop.panel])
    }

    private func showWholePage() {
        tour = nil
        panelAskedFor = nil
    }

    /// A panel VoiceOver has asked for stays.
    private func endTour() {
        if tour != nil { showWholePage() }
    }

    /// The tour's next panel, or the one before; after the page's last one, the page that follows.
    private func step(forward: Bool, by source: ReaderTurnSource) {
        guard let tour else { return }
        let target = leaves.turning(forward: forward, from: position)
        let hasMore = target.map { !$0.isAtEnd } ?? false
        let leaf = tourPages(at: leaves.index(of: position))
        switch tour.step(forward: forward, on: leaf, hasMore: hasMore) {
        case .show(let stop):
            content.noticed(.asksForPage)
            show(PanelTour(stop: stop, forward: forward, on: leaf))
            // Going on by hand puts the bars away, as a turn does.
            if source == .edgeTap, showsChrome, !barsHaveRoom { toggleChrome() }
        case .wholePage:
            endTour()
        case .turn:
            guard let target else { return }
            let next = tourPages(at: leaves.index(of: target))
            guard hasMore, let stop = PanelTour.arriving(forward: forward, on: next) else {
                return go(to: target, by: source)
            }
            go(to: ReaderPosition(page: stop.page), by: source)
            show(PanelTour(stop: stop, forward: forward, on: next))
        }
    }

    /// For a first tap at the side: once a second one follows, the two were a double tap at `place`, and no page has
    /// turned.
    private func wayBack(to place: ReaderPosition) -> () -> Void {
        let putBack = rememberPlace()
        let offered = offered
        return {
            endTour()
            movingForward = true
            putBack()
            // While a page curls, the reader may be ahead of the page under the finger by a turn of its own.
            move(place, .edgeTap)
            self.offered = offered
        }
    }

    /// The pages a tour is on. They change with the shape of the screen, and once a page has been drawn.
    private var tourLeaf: [PanelTour.Page]? { tour == nil ? nil : tourPages(at: leaves.index(of: position)) }

    /// Other panels come closer than before, or in other places.
    private func refitTour() {
        guard let tour, let tourLeaf, visible.contains(tour.stop.page) else { return }
        let stop = tour.refitted(on: tourLeaf)
        if stop != tour.stop || panel(at: stop) != panelAskedFor { show(PanelTour(stop: stop)) }
    }

    private func tourPages(at leaf: Int) -> [PanelTour.Page] {
        let visible = leaves.pages(at: leaf)
        return visible.map { PanelTour.Page(index: $0, panels: images.panels(of: pages[$0]), room: panelRoom(of: $0, in: visible)) }
    }

    /// The page as `ReaderPageArt` lays it out, or nil where its panels cannot come closer: it has no art here, or it
    /// scrolls. `visible` are the pages on its leaf.
    private func panelRoom(of index: Int, in visible: Range<Int>) -> PanelGuide.Page? {
        let page = pages[index]
        guard let laidOut, let picture = page.picture, !page.hasReaderControls(images: images) else { return nil }
        let shown = images.page(picture)
        let size = (shown.picture ?? shown.standIn)?.size
        let aspect = size.map { Double($0.width / max(1, $0.height)) } ?? images.pageAspect ?? 2.0 / 3.0
        guard aspect > 0, laidOut.fit(aspect: aspect) == .whole else { return nil }
        let art = laidOut.regions.wholePage(aspect: aspect, at: index, in: visible, rightToLeft: book.isRightToLeft)
        return PanelGuide.Page(art: CGRect(origin: .zero, size: art), screen: laidOut.surface,
                               above: Double(laidOut.covered.top), below: Double(laidOut.covered.bottom),
                               length: Double(laidOut.surface.height), canZoom: true)
    }

    /// Where no panel can come closer, the tip about it would not be true.
    private var hasCloserPanel: Bool {
        tourPages(at: leaves.index(of: position)).contains { page in
            guard let room = page.room else { return false }
            return page.panels.contains { PanelGuide.comesCloser($0, on: room) }
        }
    }

    private var letsTipShow: Bool {
        // The note about a hidden comic and the way back stand in the tip's place.
        guard tips.isDue || tips.shown != nil, hidden == nil, offered == nil, let tip = tips.current else { return false }
        let showsArt = !visible.isEmpty && visible.allSatisfy { position in
            let page = pages[position]
            guard !images.needsOriginal(page), let picture = page.picture else { return false }
            return images.page(picture).picture != nil
        }
        return ReaderHints.Moment(showsControls: showsChrome, controlsStay: barsHaveRoom,
                                  isCovered: !isReading || showsTranscriptNow, isReadingAloud: hasReadToMeBar,
                                  showsArt: showsArt,
                                  comesCloser: tip == .doubleTap && (isColumn ? !isZoomed : hasCloserPanel)).suits(tip)
    }

    // MARK: Keeping pages ready

    private struct Preparation: Equatable {
        let decoded: [ReaderPicture]
        let visible: Set<ReaderPicture>
        let mayFetch: Set<ReaderPicture>
        let visibleFile: PageFile
        let neighbourFile: PageFile
        let fetchesFramesAhead: Bool
        let longestSide: CGFloat
        let place: LetterPlace
    }

    private var preparation: Preparation {
        let isCloser = isZoomed || tour != nil || visible.contains { pages[$0].id == panelAskedFor?.page }
        let window = isColumn
            ? PagePrefetchWindow(inSight: shown, count: pages.count, connection: connection, movingForward: movingForward,
                                 isCloser: isCloser || isKept, keepsOnlyNext: book.own != nil)
            : PagePrefetchWindow(leaves: leaves, current: leaves.index(of: position), connection: connection,
                                 movingForward: movingForward, isCloser: isCloser || isKept,
                                 keepsOnlyNext: book.own != nil)
        func pictures(_ positions: some Sequence<Int>) -> [ReaderPicture] {
            positions.compactMap { pages[$0].picture }
        }
        // Letters are drawn sharper for somebody who comes closer, and Read to me goes from panel to panel. In a column it
        // only scrolls there.
        let isClose = isCloser || isReadingAloud && !isColumn
        // How many pages of a column show changes all the time, so its pages are always drawn for two.
        let place = LetterPlace(width: pageRoom.width, height: pageRoom.height, scale: displayScale, isClose: isClose,
                                pages: isColumn ? 2 : visible.count, alone: laidOut?.alone)
        return Preparation(decoded: pictures(window.decoded), visible: Set(pictures(shown)),
                           mayFetch: Set(pictures(window.mayFetch)),
                           visibleFile: window.visibleFile, neighbourFile: window.neighbourFile,
                           fetchesFramesAhead: window.fetchesFramesAhead,
                           longestSide: max(size.width, size.height) * displayScale, place: place)
    }

    /// Low Data Mode does not make the pages of a comic that is kept offline any smaller: they are here.
    private var isKept: Bool {
        guard connection == .lowData, let keptComic else { return false }
        return OfflineLibrary.shared.state(of: keptComic) == .kept
    }

    private func prepare(_ wanted: Preparation) {
        // Before the first layout the size to decode for is not known.
        guard wanted.longestSide > 0, wanted.place.width > 0 else { return }
        content.noticed(.shows(wanted.visible.flatMap(\.files)))
        images.keep(wanted.decoded, visible: wanted.visible, mayFetch: wanted.mayFetch,
                    visibleFile: wanted.visibleFile, neighbourFile: wanted.neighbourFile,
                    fetchesFramesAhead: wanted.fetchesFramesAhead,
                    longestSide: wanted.longestSide, place: wanted.place, from: content)
    }
}
