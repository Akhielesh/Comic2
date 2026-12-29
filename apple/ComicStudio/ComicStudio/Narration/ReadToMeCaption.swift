import SwiftUI

/// The line Read to me's bar shows. It is as tall whatever it says, so the page above never moves while the book is read.
/// A short line stands in the middle of its place, beside the buttons. A longer one moves along with the voice by whole
/// rows (`CaptionRows`), until a finger moves it: then it is the person's until the next line. The same line in another
/// edition starts at its top again. With VoiceOver on, and for a line nobody can tell the progress of, it stays at its
/// top and can be scrolled.
@MainActor
struct ReadToMeCaption: View {
    @ObservedObject var narrator: PublishedNarrator
    /// How many rows its place has.
    let lines: Int

    /// As laid out: the whole line, and the same words cut to one row and to two.
    @State private var whole: CGFloat = 0
    @State private var one: CGFloat = 0
    @State private var two: CGFloat = 0
    @State private var place: CGFloat = 0
    @State private var isTheirs = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.accessibilityVoiceOverEnabled) private var hasVoiceOver
    @Environment(\.scenePhase) private var scenePhase

    private static let words = "words"

    private var line: NarrationLine? { narrator.queue.line }

    /// What the words move by, for as long as it stays the same.
    private struct Following: Equatable {
        let passage: NarrationQueue.Passage?
        let rows: CaptionRows?
    }

    var body: some View {
        Text(verbatim: " ")
            .font(.callout)
            .lineLimit(lines, reservesSpace: true)
            .frame(maxWidth: .infinity)
            .hidden()
            .background { measured }
            .overlay {
                GeometryReader { space in
                    ScrollViewReader { scroll in
                        ScrollView {
                            words(height: space.size.height).font(.callout).id(Self.words)
                        }
                        .scrollBounceBehavior(.basedOnSize)
                        .dsOnScrolledByHand { isTheirs = true }
                        .onChange(of: narrator.queue.passage) {
                            isTheirs = false
                            scroll.scrollTo(Self.words, anchor: .top)
                        }
                        .task(id: Following(passage: narrator.queue.passage, rows: rows)) { await follow(scroll) }
                    }
                    .onChange(of: space.size.height, initial: true) { _, height in place = height }
                }
            }
            .padding(.leading, 14)
            .padding(.vertical, 2)
    }

    /// Nil while the words stay where they are.
    private var rows: CaptionRows? {
        guard narrator.isPlaying, !isTheirs, !hasVoiceOver, scenePhase != .background else { return nil }
        return CaptionRows(height: whole, one: one, two: two, place: place)
    }

    private func follow(_ scroll: ScrollViewProxy) async {
        guard let rows else { return }
        var shown: Int?
        while !Task.isCancelled {
            let top = rows.top(share: narrator.lineShare)
            if top != shown {
                shown = top
                withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.25)) {
                    scroll.scrollTo(Self.words, anchor: UnitPoint(x: 0, y: rows.anchor(top: top)))
                }
            }
            try? await Task.sleep(for: .milliseconds(250))
        }
    }

    /// One text for the whole reading, so VoiceOver stays on it from line to line. A new one for each line would move
    /// VoiceOver, which reads as the person moving it and pauses the voice.
    private func words(height: CGFloat) -> some View {
        Text(passage)
            .accessibilityIdentifier("readToMe.line")
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { whole = $0 }
            .frame(maxWidth: .infinity, minHeight: height, alignment: .leading)
            .environment(\.layoutDirection, isRightToLeft ? .rightToLeft : .leftToRight)
    }

    private var measured: some View {
        ZStack {
            row(1).onGeometryChange(for: CGFloat.self) { $0.size.height } action: { one = $0 }
            row(2).onGeometryChange(for: CGFloat.self) { $0.size.height } action: { two = $0 }
        }
        .hidden()
        .accessibilityHidden(true)
    }

    private func row(_ limit: Int) -> some View {
        Text(passage)
            .font(.callout)
            .lineLimit(limit)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// The words, after the name of whoever says them. A narrator's line has no name.
    private var passage: AttributedString {
        guard let line else { return AttributedString("No words on this page.") }
        var text = AttributedString(line.text)
        text.languageIdentifier = line.language
        guard let name = line.name else { return text }
        var speaker = AttributedString(name.text)
        speaker.languageIdentifier = name.language
        speaker.font = Font.callout.weight(.semibold)
        return speaker + AttributedString("  ") + text
    }

    private var isRightToLeft: Bool {
        Locale.Language(identifier: line?.language ?? "en").characterDirection == .rightToLeft
    }
}
