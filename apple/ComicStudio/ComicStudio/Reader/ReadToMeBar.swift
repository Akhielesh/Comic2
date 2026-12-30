import SwiftUI

// Read to me in the reader (R60): the button that starts it, and what ties the player to the book on screen.
// `ReaderPages` builds one `ReadToMeContext` and hands it to `ReadToMeBar` and to `readToMeLifecycle`. The lifecycle
// owns the player (`PublishedNarrator`) for as long as the reader shows a book, passes it to the button, the transcript
// and `NarrationHighlight` through the environment, and shows the player's bar (`Narration/ReadToMePlayerBar`) under the
// reader while something is read, so the reader's other files never name the player.

/// What Read to me knows about the reader: the book, the pages of the edition on screen, the current page's index,
/// the edition, whether the pages are being read (no sheet over them) and how to turn to a page, which goes through
/// the reader's own page selection like the Previous and Next buttons.
struct ReadToMeContext {
    let book: PublishedBook
    let pages: [PublishedBookPage]
    let index: Int
    let language: String
    let isReading: Bool
    let turn: (PublishedBookPage) -> Void
    /// The byline for the lock screen, when the reader knows one the book itself does not give.
    var creator: String?
    /// The comic's id, where the reading may leave its line on this device; nil for one that leaves no place behind.
    var keptComic: String?
    /// The voice read the book to its end: the place for the End card. The reading itself has stopped.
    var finished: (() -> Void)?
    /// The End card shows, and `page` is the one read last.
    var isAtEnd = false
    /// Whether the bar opens with the comic, as far as the reader can say; nil before its pages are laid out.
    var ready: ReadyReading?
    /// What brought the reader to `page`.
    var turnedBy = ReaderTurnSource.controls
    /// Only for a vertical comic that is read as one column.
    var column: ReadToMeColumn?

    /// The current page (in a spread, the one the reader has selected).
    var page: PublishedBookPage { pages[index] }

    /// The line a reading begins with that is asked for now: where the person looks in a column, and nil for the page's
    /// first.
    fileprivate func firstLine(in script: NarrationScript) -> String? {
        guard let column, let spot = column.place(), spot.position == ReaderPosition(page: index) else { return nil }
        return column.line(spot, script)
    }
}

/// What Read to me knows of a vertical comic's column, where the page shown need not be the one being read.
struct ReadToMeColumn {
    /// Where the column is, or is on its way to.
    let place: () -> ColumnPlan.Spot?
    /// Where it lies still, as it said last.
    let rest: ColumnPlan.Rest?
    /// How often the person has scrolled it and let it come to rest, which can be in the same place twice. The reading
    /// moves for nothing else: not for a phone that is turned, nor for words that open beside the pages.
    let restsByHand: Int
    /// The place the person has just gone back to.
    let wentBackTo: ColumnPlan.Spot?
    /// The first line that is not off the top there, on the picture that shows.
    let line: (ColumnPlan.Spot, NarrationScript) -> String?
}

/// Starts reading at the current page, in a column where the person looks on it; nothing when this edition has no words to
/// read. Its bar ends the reading.
@MainActor
struct ReadToMeBar: View {
    let context: ReadToMeContext
    let accent: Color

    @Environment(\.readToMeNarrator) private var narrator
    @Environment(\.publicationContent) private var source

    var body: some View {
        if let narrator, context.hasWords {
            Button {
                narrator.toggle(context, source: source)
            } label: {
                ViewThatFits(in: .horizontal) {
                    Label("Read to me", systemImage: Self.symbol)
                        .font(.subheadline.weight(.semibold)).fixedSize(horizontal: true, vertical: false)
                    Image(systemName: Self.symbol)
                }
                .frame(minWidth: 44, minHeight: 44)
            }
            .accessibilityLabel("Read to me")
            .accessibilityHint("Reads this comic aloud from this page.")
            .accessibilityInputLabels(["Read to me", "Read"])
            .accessibilityAddTraits(.startsMediaSession)
            .accessibilityIdentifier("reader.readToMe")
            .tint(accent)
        }
    }

    private static let symbol = "speaker.wave.2.fill"
}

/// What the page and the transcript can ask of Read to me.
struct ReadToMeActions {
    /// Reads from the page shown, or stops. One that is ready begins.
    let toggle: () -> Void
    /// Reads on from the line with this id.
    let read: (_ line: String) -> Void
}

extension PublishedNarrator {
    /// The button, the page's own action and ⌘R: read from the page shown, or stop.
    fileprivate func toggle(_ context: ReadToMeContext, source: PublicationContentSource) {
        if queue.isReady {
            play()
        } else if queue.isActive {
            close(context)
        } else {
            begin(context, source: source)
        }
    }

    /// Reads from what the reader shows now.
    func begin(_ context: ReadToMeContext, source: PublicationContentSource) {
        let reading = context.reading
        start(reading, source: source, from: context.firstLine(in: reading.script))
    }

    /// The person puts the bar away. Where it opens with the comic, it does not do so again.
    fileprivate func close(_ context: ReadToMeContext) {
        if context.book.opensReadAloud, let comic = context.comicID {
            Self.closed.note(comic, isKept: context.keptComic != nil)
        }
        stop()
    }

    /// The comics whose bar was put away. A UI test starts with none and leaves none behind.
    fileprivate static let closed: ClosedReadings = {
        #if DEBUG && targetEnvironment(simulator)
        if DebugLaunchRoute.isUITestLaunch { return ClosedReadings(defaults: nil) }
        #endif
        return ClosedReadings(defaults: .standard)
    }()

    fileprivate func read(from line: String, in context: ReadToMeContext, source: PublicationContentSource) {
        if queue.isActive {
            read(from: line)
        } else {
            start(context.reading, source: source, from: line)
        }
    }
}

extension View {
    /// Owns Read to me's player while the reader shows a book and hands it to the `ReadToMeBar` and
    /// `NarrationHighlight` below. The reading follows the page and the edition the reader shows, waits while a sheet
    /// is over the pages and ends when the reader closes; its bar shows under the reader while it lasts, on the same
    /// paper, and `changed` says so to the reader around it. Where the app was ended with it on, it is back on its line,
    /// paused. With a comic made for it the bar opens by itself and waits for Play; until then only `showsBar` is true.
    /// `joinsRow`: the reader's own row lies on the bar, the two as one panel.
    @MainActor
    func readToMeLifecycle(_ context: ReadToMeContext, palette: ReaderPalette, joinsRow: Bool,
                           changed: @escaping (_ showsBar: Bool, _ hasBegun: Bool, _ isPlaying: Bool) -> Void) -> some View {
        modifier(ReadToMeLifecycle(context: context, palette: palette, joinsRow: joinsRow, changed: changed))
    }
}

@MainActor
private struct ReadToMeLifecycle: ViewModifier {
    let context: ReadToMeContext
    let palette: ReaderPalette
    let joinsRow: Bool
    let changed: (_ showsBar: Bool, _ hasBegun: Bool, _ isPlaying: Bool) -> Void

    @StateObject private var narrator = PublishedNarrator()
    @AppStorage(ReadToMePreferences.skipsSoundEffectsKey) private var skipsSoundEffects = false
    /// The narrators chosen in Reader settings.
    @AppStorage(ReadToMePreferences.voicesKey) private var voices = ""
    @Environment(\.publicationContent) private var source
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.presentedLayer) private var layer
    @Environment(\.readerScreenLight) private var light
    @Environment(PresentationStack.self) private var presentations

    /// What the reader shows, as one value: a new edition can change the pages and the page's position together.
    private struct Shown: Equatable {
        let pages: [PublishedBookPage]
        let index: Int
        let language: String
    }

    /// Whether there is a bar, and whether the voice has ever begun.
    private struct Standing: Equatable {
        let showsBar: Bool
        let hasBegun: Bool
    }

    func body(content: Content) -> some View {
        let queue = narrator.queue
        // One that nobody has played leaves the End card to itself, and is back on the pages.
        let showsBar = queue.isActive && !(queue.isReady && context.isAtEnd)
        followsReader(
            content
                .environment(\.readToMeNarrator, narrator)
                .environment(\.isReadingAloud, queue.hasBegun)
                .environment(\.hasReadToMeBar, showsBar)
                .environment(\.readToMeActions, context.hasWords ? actions : nil)
                .safeAreaInset(edge: .bottom, spacing: 0) {
                    if showsBar {
                        ReadToMePlayerBar(narrator: narrator, skipsSoundEffects: $skipsSoundEffects,
                                          isRightToLeft: context.book.isRightToLeft, palette: palette,
                                          showsProgress: !joinsRow, close: { narrator.close(context) })
                            .transition(reduceMotion ? .identity : .move(edge: .bottom).combined(with: .opacity))
                    }
                }
                .animation(reduceMotion ? nil : .easeInOut(duration: 0.25), value: showsBar)
                .onChange(of: Standing(showsBar: showsBar, hasBegun: queue.hasBegun)) { _, now in
                    changed(now.showsBar, now.hasBegun, narrator.isPlaying)
                }
                .onChange(of: narrator.isPlaying) { _, isPlaying in
                    light?.reads(isPlaying, isStoppedByHand: narrator.queue.holds.contains(.person))
                    // The voice does not read under the End card: its page comes back first, whatever started it there.
                    if isPlaying { context.turn(context.page) }
                }
                // Before a reading that was asked for, which then plays on from the line.
                .onAppear { narrator.comeBack(context.reading, source: source, fromAnyPage: context.column != nil) }
                .background {
                    // Offered only while there is something to read, so ⌘R is not a command that does nothing, and never by a
                    // reader that lies under another.
                    if context.hasWords, presentations.layers.isInFront(layer) {
                        Color.clear
                            .focusedSceneValue(\.readToMeCommand, ScreenCommand { narrator.toggle(context, source: source) })
                            .accessibilityHidden(true)
                    }
                }
        )
    }

    /// What the reader shows and which voices there are; and the end of it.
    private func followsReader(_ view: some View) -> some View {
        view
            .onChange(of: Shown(pages: context.pages, index: context.index, language: context.language)) { follow() }
            .onChange(of: skipsSoundEffects) { follow() }
            .onChange(of: context.column?.restsByHand) { settle() }
            .onChange(of: voices) { narrator.voicesChanged() }
            .onChange(of: InstalledVoices.shared.changes) { narrator.voicesChanged() }
            // Reader settings lists the voices, so they are looked up before it can be opened.
            .task { await InstalledVoices.shared.lookAhead() }
            .onChange(of: context.isReading) { narrator.cover(!context.isReading) }
            .readToMeOnRequest(context, narrator: narrator)
            .modifier(ReadToMeWithComic(context: context, narrator: narrator))
            .onDisappear {
                narrator.stop()
                light?.reads(false)
            }
            .alert(narrator.problem?.title ?? "", isPresented: Binding(
                get: { narrator.problem != nil },
                set: { if !$0 { narrator.problem = nil } }
            )) {
                Button("OK", role: .cancel) { }
            } message: {
                Text(narrator.problem?.message ?? "")
            }
    }

    private var actions: ReadToMeActions {
        ReadToMeActions(toggle: { narrator.toggle(context, source: source) },
                        read: { narrator.read(from: $0, in: context, source: source) })
    }

    private func follow() {
        // The whole book's words are gathered for this, so not on every page turned in silence.
        guard narrator.queue.isActive else { return }
        let reading = context.reading
        // Gone back to the exact place, the reading begins there too.
        let spot = context.turnedBy == .wayBack ? context.column?.wentBackTo : nil
        narrator.follow(reading, isScrolled: context.turnedBy == .scroll,
                        goesOn: context.column != nil && context.turnedBy == .edgeTap,
                        from: spot.flatMap { context.column?.line($0, reading.script) })
    }

    /// The column lies still. Whether the reading goes along depends on what is in sight there.
    private func settle() {
        guard narrator.queue.isActive else { return }
        guard let column = context.column else {
            // VoiceOver has come on, and the pages are turned one by one: only this one is in sight now.
            return narrator.settle(on: context.index, inSight: context.index..<context.index + 1, reader: context.index,
                                   line: nil)
        }
        guard let rest = column.rest else { return }
        // A page reached in the last moment is heard of first, whichever change SwiftUI tells of first.
        follow()
        narrator.settle(on: rest.spot.position.page, inSight: rest.inSight, reader: context.index,
                        line: column.line(rest.spot, narrator.queue.script))
    }
}

/// The bar opens with a comic made for it. That is decided once, when the comic's pages first show: after a reading that
/// comes back or was asked for, and whatever changes later.
@MainActor
private struct ReadToMeWithComic: ViewModifier {
    let context: ReadToMeContext
    let narrator: PublishedNarrator

    @State private var isShown = false
    @State private var isDecided = false
    @Environment(\.publicationContent) private var source
    @Environment(PresentationStack.self) private var screens

    /// The pages are laid out, and nothing covers them.
    private var isDue: Bool { isShown && !isDecided && context.isReading && context.ready != nil }

    func body(content: Content) -> some View {
        content
            .onAppear { isShown = true }
            .onChange(of: isDue) { _, isDue in if isDue { decide() } }
    }

    private func decide() {
        isDecided = true
        guard var ready = context.ready, ready.isMeantForIt, let comic = context.comicID else { return }
        ready.isReading = narrator.queue.isActive || ReadToMeRequest.shared.isWaiting(for: comic, in: screens)
        ready.wasClosed = PublishedNarrator.closed.contains(comic)
        if ready.opens { narrator.makeReady(context.reading, source: source) }
    }
}

private struct ReadToMeNarratorKey: EnvironmentKey {
    static let defaultValue: PublishedNarrator? = nil
}

private struct IsReadingAloudKey: EnvironmentKey {
    static let defaultValue = false
}

private struct HasReadToMeBarKey: EnvironmentKey {
    static let defaultValue = false
}

private struct ReadToMeActionsKey: EnvironmentKey {
    static var defaultValue: ReadToMeActions? { nil }
}

extension EnvironmentValues {
    /// Read to me's player for the reader on screen, set by `readToMeLifecycle`; nil outside a reader.
    var readToMeNarrator: PublishedNarrator? {
        get { self[ReadToMeNarratorKey.self] }
        set { self[ReadToMeNarratorKey.self] = newValue }
    }

    /// nil outside a reader, and where the edition has no words to read.
    var readToMeActions: ReadToMeActions? {
        get { self[ReadToMeActionsKey.self] }
        set { self[ReadToMeActionsKey.self] = newValue }
    }

    /// Read to me's bar shows under the reader, also while it only waits for the first Play.
    var hasReadToMeBar: Bool {
        get { self[HasReadToMeBarKey.self] }
        set { self[HasReadToMeBarKey.self] = newValue }
    }

    /// Whether Read to me is on, playing or paused. While it is, the arrow keys and Space are its own (EXPERIENCE
    /// § 2.10), so the reader's page buttons give up theirs.
    var isReadingAloud: Bool {
        get { self[IsReadingAloudKey.self] }
        set { self[IsReadingAloudKey.self] = newValue }
    }
}
