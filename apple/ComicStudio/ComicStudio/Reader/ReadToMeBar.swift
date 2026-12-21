import SwiftUI

// Read to Me (R60): the control in the reader's bottom bar, the player and the rules for how long a reading lasts.
// `ReaderPages` builds one `ReadToMeContext` and hands it to `ReadToMeBar` and to `readToMeLifecycle`. The lifecycle
// owns the player (`PublishedNarrator`) for as long as the reader shows a book and passes it to the bar and to
// `NarrationHighlight` through the environment, so the reader's other files never name the player.

/// What Read to Me knows about the reader: the book, the pages of the edition on screen, the current page's index,
/// the edition, whether the pages are being read (no sheet over them) and how to turn to a page, which goes through
/// the reader's own page selection like the Previous and Next buttons.
struct ReadToMeContext {
    let book: PublishedBook
    let pages: [PublishedBookPage]
    let index: Int
    let language: String
    let isReading: Bool
    let turn: (PublishedBookPage) -> Void

    /// The current page (in a spread, the one the reader has selected).
    var page: PublishedBookPage { pages[index] }
}

/// Read to Me for the current page; nothing when the page is withheld or has no lines to read.
@MainActor
struct ReadToMeBar: View {
    let context: ReadToMeContext
    let accent: Color

    @Environment(\.readToMeNarrator) private var narrator

    var body: some View {
        if let narrator {
            ReadToMeButton(narrator: narrator, page: context.page, accent: accent)
        }
    }
}

@MainActor
private struct ReadToMeButton: View {
    @ObservedObject var narrator: PublishedNarrator
    let page: PublishedBookPage
    let accent: Color

    @Environment(\.publicationContent) private var content

    var body: some View {
        if !page.isWithheld && !page.narrationLines.isEmpty {
            let title = narrator.isPlaying ? "Stop reading" : "Read to Me"
            let symbol = narrator.isPlaying ? "stop.fill" : "speaker.wave.2.fill"
            Button {
                if narrator.isPlaying {
                    narrator.stop()
                } else {
                    narrator.play(page.narrationLines, loadAudio: content.loadAudio)
                }
            } label: {
                ViewThatFits(in: .horizontal) {
                    Label(title, systemImage: symbol)
                        .font(.subheadline.weight(.semibold)).fixedSize(horizontal: true, vertical: false)
                    Image(systemName: symbol)
                }
                .frame(minWidth: 44, minHeight: 44)
            }
            .accessibilityLabel(title)
            .accessibilityValue(page.readerLabel)
            .accessibilityIdentifier("reader.readToMe")
            .tint(accent)
        }
    }
}

extension View {
    /// Owns Read to Me's player while the reader shows a book and hands it to the `ReadToMeBar` and
    /// `NarrationHighlight` below. Stops a reading when the page or the edition changes, when reading pauses (a sheet
    /// over the pages) and when the reader closes, and shows a reading that failed.
    @MainActor
    func readToMeLifecycle(_ context: ReadToMeContext) -> some View {
        modifier(ReadToMeLifecycle(context: context))
    }
}

@MainActor
private struct ReadToMeLifecycle: ViewModifier {
    let context: ReadToMeContext

    @StateObject private var narrator = PublishedNarrator()

    func body(content: Content) -> some View {
        content
            .environment(\.readToMeNarrator, narrator)
            .onChange(of: context.page) { narrator.stop() }
            .onChange(of: context.language) { narrator.stop() }
            .onChange(of: context.isReading) { if !context.isReading { narrator.stop() } }
            .onDisappear { narrator.stop() }
            .alert("Couldn’t read this page", isPresented: Binding(
                get: { narrator.playbackError != nil },
                set: { if !$0 { narrator.stop() } }
            )) {
                Button("OK", role: .cancel) { }
            } message: {
                Text(narrator.playbackError ?? "")
            }
    }
}

private struct ReadToMeNarratorKey: EnvironmentKey {
    static let defaultValue: PublishedNarrator? = nil
}

extension EnvironmentValues {
    /// Read to Me's player for the reader on screen, set by `readToMeLifecycle`; nil outside a reader.
    var readToMeNarrator: PublishedNarrator? {
        get { self[ReadToMeNarratorKey.self] }
        set { self[ReadToMeNarratorKey.self] = newValue }
    }
}
