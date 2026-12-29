import SwiftUI
import UIKit

/// Says that a comic was hidden, with Undo, on the screen it was hidden from. It leaves by itself; the Hidden comics
/// page has the comic after that.
struct HiddenComicNotice: View {
    let comic: HiddenComics.Entry
    let close: () -> Void
    @Environment(\.accessibilityVoiceOverEnabled) private var voiceOverIsOn
    @Environment(\.accessibilitySwitchControlEnabled) private var switchControlIsOn

    /// Reaching the button takes longer when the screen is moved through one control at a time.
    private var stay: Duration {
        #if DEBUG && targetEnvironment(simulator)
        // One look at the screen can take a busy CI simulator longer than the notice stays.
        if DebugLaunchRoute.isUITestLaunch { return .seconds(120) }
        #endif
        return voiceOverIsOn || switchControlIsOn ? .seconds(30) : .seconds(10)
    }

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 16) {
                words
                undo
            }
            VStack(alignment: .leading, spacing: 0) {
                words.padding(.top, 10)
                undo
            }
        }
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(DSColor.onInk)
        .padding(.horizontal, 16)
        .background(DSColor.ink, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .task(id: comic.id) {
            try? await Task.sleep(for: stay)
            if !Task.isCancelled { close() }
        }
    }

    private var words: some View {
        Text("Hidden on this \(OnDeviceWords.deviceName)")
            .accessibilityLabel("“\(comic.title)” is hidden on this \(OnDeviceWords.deviceName).")
            .accessibilityIdentifier("hidden.notice")
    }

    private var undo: some View {
        Button {
            HiddenComicsStore.shared.showAgain(comic)
            close()
        } label: {
            Text("Undo")
                .underline()
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityHint("Shows the comic again.")
        .accessibilityIdentifier("hidden.undo")
    }

    static func announce(_ comic: HiddenComics.Entry) {
        UIAccessibility.post(notification: .announcement, argument: "“\(comic.title)” is hidden. Undo is on the screen.")
    }
}

extension HiddenComicsStore {
    /// The person asked for the comic back: it returns to its places, and VoiceOver says so.
    func showAgain(_ comic: HiddenComics.Entry) {
        withAnimation(UIAccessibility.isReduceMotionEnabled ? nil : .default) { show(comic.id) }
        UIAccessibility.post(notification: .announcement, argument: "“\(comic.title)” is back in the Library.")
    }
}
