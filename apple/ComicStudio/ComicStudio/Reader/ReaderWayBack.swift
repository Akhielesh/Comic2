import Accessibility
import SwiftUI

/// The quiet button on top of the bottom bar after a jump (`WayBack`). It shows and goes with the bar, which it never
/// covers.
struct ReaderWayBack: View {
    let words: String
    let palette: ReaderPalette
    let goBack: () -> Void

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 22, style: .continuous)
        Button(action: goBack) {
            HStack(spacing: 8) {
                Image(systemName: "arrow.uturn.backward")
                    .accessibilityHidden(true)
                Text(words)
                    .monospacedDigit()
                    .lineLimit(2)
                    .minimumScaleFactor(0.6)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(palette.ink)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .frame(minHeight: 44)
            .background(palette.paper, in: shape)
            .overlay { shape.strokeBorder(palette.ink.opacity(0.25), lineWidth: 1) }
            .contentShape([.interaction, .hoverEffect], shape)
            .hoverEffect(.highlight)
        }
        .buttonStyle(ReaderBarButtonStyle())
        .accessibilityLabel(words)
        .accessibilityHint("Goes back to where you were.")
        .accessibilityIdentifier("reader.wayBack")
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .transition(.opacity)
        .task(id: words) {
            // Once the list of pages has gone, and after the name of the new page.
            guard (try? await Task.sleep(for: .seconds(1))) != nil else { return }
            var spoken = AttributedString(words + ", button")
            spoken.accessibilitySpeechAnnouncementPriority = .low
            AccessibilityNotification.Announcement(spoken).post()
        }
    }
}
