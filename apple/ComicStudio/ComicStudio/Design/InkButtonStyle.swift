import SwiftUI

/// The app's filled button, drawn as the Library's Read button is: ink, or raised paper with quiet words while it is off.
/// The app draws it itself because the system fades the words of a prominent button that is off until they are hard to
/// read, and has a red of its own for the destructive role where the app's chrome is ink and paper.
struct InkButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        Filled(configuration: configuration)
    }

    private struct Filled: View {
        let configuration: ButtonStyleConfiguration
        @Environment(\.isEnabled) private var isEnabled

        var body: some View {
            configuration.label
                .font(.headline)
                .foregroundStyle(isEnabled ? DSColor.onInk : DSColor.muted)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 18)
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity, minHeight: 50)
                .background(isEnabled ? DSColor.ink : DSColor.paperRaised,
                            in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                .contentShape([.interaction, .hoverEffect], RoundedRectangle(cornerRadius: 10, style: .continuous))
                .hoverEffect(.highlight)
                .opacity(configuration.isPressed ? 0.8 : 1)
        }
    }
}
