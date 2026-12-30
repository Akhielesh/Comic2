import SwiftUI

/// The app's second button: the filled button's shape in outline, so it stands beside `InkButtonStyle` without asking
/// for the same attention. A screen may have several.
struct OutlineButtonStyle: ButtonStyle {
    /// As wide as the filled button it stands under.
    var fillsWidth = false
    /// Its words and its edge, on a paper that is not the app's own.
    var words = DSColor.ink
    var edge = DSColor.controlEdge

    func makeBody(configuration: Configuration) -> some View {
        Outlined(configuration: configuration, look: self)
    }

    private struct Outlined: View {
        let configuration: ButtonStyleConfiguration
        let look: OutlineButtonStyle
        @Environment(\.isEnabled) private var isEnabled

        var body: some View {
            configuration.label
                .multilineTextAlignment(.center)
                .dsOutlined(words: isEnabled ? look.words : DSColor.muted, edge: look.edge, fillsWidth: look.fillsWidth)
                .opacity(configuration.isPressed ? 0.6 : 1)
        }
    }
}

extension View {
    /// The words and the outline of a second button, for one that draws its own label.
    func dsOutlined(words: Color = DSColor.ink, edge: Color = DSColor.controlEdge, fillsWidth: Bool = false) -> some View {
        let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)
        return font(.subheadline.weight(.semibold))
            .foregroundStyle(words)
            .padding(.horizontal, 14)
            .padding(.vertical, 8)
            .frame(maxWidth: fillsWidth ? .infinity : nil, minHeight: 48)
            .overlay { shape.strokeBorder(edge, lineWidth: 1) }
            .contentShape([.interaction, .hoverEffect], shape)
            .hoverEffect(.highlight)
    }
}
