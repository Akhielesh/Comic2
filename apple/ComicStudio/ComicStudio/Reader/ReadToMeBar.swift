import SwiftUI

// Read to me in the reader (R60): the button that starts and stops it, and what ties the player to the book on screen.
// `ReaderPages` builds one `ReadToMeContext` and hands it to `ReadToMeBar` and to `readToMeLifecycle`. The lifecycle
// owns the player (`PublishedNarrator`) for as long as the reader shows a book, passes it to the button and to
// `NarrationHighlight` through the environment, and shows the player's bar (`Narration/ReadToMePlayerBar`) under the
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
    /// The voice read the book to its end: the place for the End card. The reading itself has stopped.
    var finished: (() -> Void)?

    /// The current page (in a spread, the one the reader has selected).
    var page: PublishedBookPage { pages[index] }
}

/// Starts reading at the current page, or stops; nothing when this edition has no words to read.
@MainActor
struct ReadToMeBar: View {
    let context: ReadToMeContext
    let accent: Color

    @Environment(\.readToMeNarrator) private var narrator

    var body: some View {
        if let narrator, context.hasWords {
            ReadToMeButton(narrator: narrator, context: context, accent: accent)
        }
    }
}

@MainActor
private struct ReadToMeButton: View {
    @ObservedObject var narrator: PublishedNarrator
    let context: ReadToMeContext
    let accent: Color

    @Environment(\.publicationContent) private var source

    var body: some View {
        let isActive = narrator.queue.isActive
        let title = isActive ? "Stop reading" : "Read to me"
        let symbol = isActive ? "stop.fill" : "speaker.wave.2.fill"
        let spoken: [String] = isActive ? ["Stop reading", "Stop"] : ["Read to me", "Read"]
        Button {
            narrator.toggle(context, source: source)
        } label: {
            ViewThatFits(in: .horizontal) {
                Label(title, systemImage: symbol)
                    .font(.subheadline.weight(.semibold)).fixedSize(horizontal: true, vertical: false)
                Image(systemName: symbol)
            }
            .frame(minWidth: 44, minHeight: 44)
        }
        .accessibilityLabel(title)
        .accessibilityHint(isActive ? "" : "Reads this comic aloud from this page.")
        .accessibilityInputLabels(spoken)
        .accessibilityAddTraits(isActive ? [] : .startsMediaSession)
        .accessibilityIdentifier("reader.readToMe")
        .tint(accent)
    }
}

extension PublishedNarrator {
    /// The button and ⌘R: read from the page shown, or stop.
    fileprivate func toggle(_ context: ReadToMeContext, source: PublicationContentSource) {
        if queue.isActive {
            stop()
        } else {
            start(context.reading, source: source)
        }
    }
}

extension View {
    /// Owns Read to me's player while the reader shows a book and hands it to the `ReadToMeBar` and
    /// `NarrationHighlight` below. The reading follows the page and the edition the reader shows, waits while a sheet
    /// is over the pages and ends when the reader closes; its bar shows under the reader while it lasts, on the same
    /// paper, and `isOn` says so to the reader around it.
    @MainActor
    func readToMeLifecycle(_ context: ReadToMeContext, palette: ReaderPalette, isOn: Binding<Bool>) -> some View {
        modifier(ReadToMeLifecycle(context: context, palette: palette, isOn: isOn))
    }
}

@MainActor
private struct ReadToMeLifecycle: ViewModifier {
    let context: ReadToMeContext
    let palette: ReaderPalette
    let isOn: Binding<Bool>

    @StateObject private var narrator = PublishedNarrator()
    @AppStorage(ReadToMePreferences.skipsSoundEffectsKey) private var skipsSoundEffects = false
    @Environment(\.publicationContent) private var source
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    /// What the reader shows, as one value: a new edition can change the pages and the page's position together.
    private struct Shown: Equatable {
        let pages: [PublishedBookPage]
        let index: Int
        let language: String
    }

    func body(content: Content) -> some View {
        let isActive = narrator.queue.isActive
        content
            .environment(\.readToMeNarrator, narrator)
            .environment(\.isReadingAloud, isActive)
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if isActive {
                    ReadToMePlayerBar(narrator: narrator, skipsSoundEffects: $skipsSoundEffects,
                                      isRightToLeft: context.book.isRightToLeft, palette: palette)
                        .transition(reduceMotion ? .identity : .move(edge: .bottom).combined(with: .opacity))
                }
            }
            .animation(reduceMotion ? nil : .easeInOut(duration: 0.25), value: isActive)
            .onChange(of: isActive) { _, active in isOn.wrappedValue = active }
            .background {
                // Offered only while there is something to read, so ⌘R is not a command that does nothing.
                if context.hasWords {
                    Color.clear
                        .focusedSceneValue(\.readToMeCommand, ScreenCommand { narrator.toggle(context, source: source) })
                        .accessibilityHidden(true)
                }
            }
            .onChange(of: Shown(pages: context.pages, index: context.index, language: context.language)) { follow() }
            .onChange(of: skipsSoundEffects) { follow() }
            .onChange(of: context.isReading) { narrator.cover(!context.isReading) }
            .readToMeOnRequest(context, narrator: narrator)
            .onDisappear { narrator.stop() }
            .alert(narrator.problem?.title ?? "", isPresented: Binding(
                get: { narrator.problem != nil },
                set: { if !$0 { narrator.problem = nil } }
            )) {
                Button("OK", role: .cancel) { }
            } message: {
                Text(narrator.problem?.message ?? "")
            }
    }

    private func follow() {
        // The whole book's words are gathered for this, so not on every page turned in silence.
        if narrator.queue.isActive { narrator.follow(context.reading) }
    }
}

private struct ReadToMeNarratorKey: EnvironmentKey {
    static let defaultValue: PublishedNarrator? = nil
}

private struct IsReadingAloudKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    /// Read to me's player for the reader on screen, set by `readToMeLifecycle`; nil outside a reader.
    var readToMeNarrator: PublishedNarrator? {
        get { self[ReadToMeNarratorKey.self] }
        set { self[ReadToMeNarratorKey.self] = newValue }
    }

    /// Whether Read to me is on, playing or paused. While it is, the arrow keys and Space are its own (EXPERIENCE
    /// § 2.10), so the reader's page buttons give up theirs.
    var isReadingAloud: Bool {
        get { self[IsReadingAloudKey.self] }
        set { self[IsReadingAloudKey.self] = newValue }
    }
}
