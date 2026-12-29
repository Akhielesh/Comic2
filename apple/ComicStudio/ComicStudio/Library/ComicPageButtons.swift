import SwiftUI

/// An outlined control on a comic's page. It is as wide as the place it is given, so two of them are halves of a row.
/// Up to the usual text sizes its words stay on one line; larger ones wrap, each control on a row of its own.
struct ComicPageButtonLabel<Symbol: View>: View {
    let title: String
    @ViewBuilder let symbol: () -> Symbol
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
        let wraps = typeSize.stacksComicControls
        let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)
        HStack(spacing: 8) {
            symbol().accessibilityHidden(true)
            Text(title)
                .multilineTextAlignment(.leading)
                .lineLimit(wraps ? nil : 1)
                .minimumScaleFactor(wraps ? 1 : 0.8)
        }
        .font(.subheadline.weight(.semibold).monospacedDigit())
        .foregroundStyle(isEnabled ? DSColor.ink : DSColor.muted)
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity, minHeight: 48)
        .overlay { shape.strokeBorder(DSColor.controlEdge, lineWidth: 1) }
        .contentShape([.interaction, .hoverEffect], shape)
        .hoverEffect(.highlight)
    }
}

/// Controls beside one another in equal parts, or one under the other where the text is too large for that.
struct ComicPageRow<Content: View>: View {
    @ViewBuilder let content: () -> Content
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let layout = typeSize.stacksComicControls
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 10))
            : AnyLayout(HStackLayout(spacing: 10))
        layout { content() }
    }
}

extension DynamicTypeSize {
    /// Half of an iPhone is too narrow for a control's words from here on.
    var stacksComicControls: Bool { self > .xLarge }
}
