import Accessibility
import SwiftUI

/// The short words a screen says once something is done, such as "Link copied". VoiceOver says them too.
@MainActor
@Observable
final class ShortNotice {
    private(set) var words: String?
    @ObservationIgnored private var end: Task<Void, Never>?

    func show(_ words: String) {
        self.words = words
        AccessibilityNotification.Announcement(words).post()
        end?.cancel()
        end = Task {
            try? await Task.sleep(for: .seconds(2))
            if !Task.isCancelled { self.words = nil }
        }
    }
}

/// Those words in an ink capsule, over the bottom of the screen. It takes no taps, and it has been announced.
struct NoticeCapsule: View {
    let words: String

    var body: some View {
        Text(words)
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(DSColor.onInk)
            .multilineTextAlignment(.center)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            // A capsule on one line, which a second line does not make rounder.
            .background(DSColor.ink, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .allowsHitTesting(false)
            .accessibilityHidden(true)
            .transition(.opacity)
    }
}

extension View {
    /// Shows the screen's short notices over it, clear of the tab bar, and lets what is on the screen give them.
    func showsNotices(_ notice: ShortNotice) -> some View {
        modifier(ShortNotices(notice: notice))
    }
}

private struct ShortNotices: ViewModifier {
    let notice: ShortNotice
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .environment(notice)
            .overlay(alignment: .bottom) {
                if let words = notice.words {
                    VStack(spacing: 8) {
                        NoticeCapsule(words: words)
                        OfflineNoteRoom()
                    }
                    .padding(16)
                }
            }
            .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: notice.words)
    }
}
