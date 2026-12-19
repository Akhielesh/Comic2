import SwiftUI

// Read to Me (R60): the control in the reader's bottom bar and the rules for how long a reading lasts. The player is
// `PublishedNarrator`, which `ReaderPages` owns so a reading survives the bar moving between layouts.

/// Read to Me for the page on screen; nothing when the page is withheld or has no lines to read.
@MainActor
struct ReadToMeBar: View {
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
    /// Stops Read to Me when the page or the edition changes, when reading pauses (a sheet over the pages) and when
    /// the reader closes, and shows a reading that failed.
    @MainActor
    func readToMeLifecycle(_ narrator: PublishedNarrator, page: PublishedBookPage, language: String,
                           isReading: Bool) -> some View {
        modifier(ReadToMeLifecycle(narrator: narrator, page: page, language: language, isReading: isReading))
    }
}

@MainActor
private struct ReadToMeLifecycle: ViewModifier {
    @ObservedObject var narrator: PublishedNarrator
    let page: PublishedBookPage
    let language: String
    let isReading: Bool

    func body(content: Content) -> some View {
        content
            .onChange(of: page) { narrator.stop() }
            .onChange(of: language) { narrator.stop() }
            .onChange(of: isReading) { if !isReading { narrator.stop() } }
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
