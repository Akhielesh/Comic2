import SwiftUI

/// What the comic is about. On iPhone it shows its first three lines, and all of it after a tap; where there is room
/// for all of it, and at the accessibility sizes, nothing is cut.
struct ComicSynopsis: View {
    let text: String
    let mayCut: Bool
    @Environment(\.layoutDirection) private var layoutDirection
    @State private var isOpen = false
    @State private var wholeHeight: CGFloat = 0
    @State private var shownHeight: CGFloat = 0

    private static let lines = 3

    private var isCut: Bool { mayCut && !isOpen && wholeHeight > shownHeight + 1 }

    var body: some View {
        if mayCut && !isOpen {
            Button { isOpen = true } label: { shortened }
                .buttonStyle(.plain)
                .allowsHitTesting(isCut)
                // VoiceOver reads all of it either way. Voice Control and a keyboard get the button only while it does
                // something.
                .accessibilityRemoveTraits(isCut ? [] : .isButton)
                .accessibilityLabel(text)
                .accessibilityHint(isCut ? "Shows the rest." : "")
                .accessibilityInputLabels(["Show more"])
                .accessibilityIdentifier("comic.summary")
        } else {
            words
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityIdentifier("comic.summary")
        }
    }

    private var words: some View {
        Text(text)
            .font(.body)
            .foregroundStyle(DSColor.ink)
            .lineSpacing(3)
            .multilineTextAlignment(.leading)
    }

    private var shortened: some View {
        words
            .lineLimit(Self.lines)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { shownHeight = $0 }
            .background(alignment: .top) {
                // The whole text in the same width, only to know whether anything is missing.
                words
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .hidden()
                    .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { wholeHeight = $0 }
            }
            .overlay(alignment: .bottomTrailing) {
                if isCut { more }
            }
            .contentShape(Rectangle())
    }

    /// At the end of the last line, so it takes no line of its own; the words before it go over into the paper.
    private var more: some View {
        // A gradient's own points do not turn round with the layout.
        let isTurned = layoutDirection == .rightToLeft
        return Text("More")
            .font(.body.weight(.semibold))
            .foregroundStyle(DSColor.ink)
            .padding(.leading, 44)
            .background {
                HStack(spacing: 0) {
                    LinearGradient(colors: [DSColor.paper.opacity(0), DSColor.paper],
                                   startPoint: isTurned ? .trailing : .leading,
                                   endPoint: isTurned ? .leading : .trailing)
                        .frame(width: 40)
                    DSColor.paper
                }
            }
    }
}
