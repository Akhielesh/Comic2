import SwiftUI

/// A short line at the bottom of the screen that says what was just done, with Undo. It leaves by itself.
struct UndoNotice: View {
    let words: String
    /// The same for VoiceOver, with the name of what it is about.
    let spokenWords: String
    let undoHint: String
    /// `<name>.notice` and `<name>.undo` are what a UI test finds them by.
    let name: String
    /// Another one starts the time again.
    let id: String
    let undo: () -> Void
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
                line
                button
            }
            VStack(alignment: .leading, spacing: 0) {
                line.padding(.top, 10)
                button
            }
        }
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(DSColor.onInk)
        .padding(.horizontal, 16)
        .background(DSColor.ink, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .task(id: id) {
            try? await Task.sleep(for: stay)
            if !Task.isCancelled { close() }
        }
    }

    private var line: some View {
        Text(words)
            .accessibilityLabel(spokenWords)
            .accessibilityIdentifier(name + ".notice")
    }

    private var button: some View {
        Button {
            undo()
            close()
        } label: {
            Text("Undo")
                .underline()
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityHint(undoHint)
        .accessibilityIdentifier(name + ".undo")
    }
}
