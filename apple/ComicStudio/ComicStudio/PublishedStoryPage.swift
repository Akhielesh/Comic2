import SwiftUI

/// The story-under design from the published page plate. The caller supplies the reader's
/// usual artwork view so image loading, withholding and retry behavior are shared.
struct PublishedStoryPage<Artwork: View>: View {
    let plate: PublishedStoryPlate
    /// Whether the captions can be selected, and so copied to other devices.
    var letsCopy = true
    @ViewBuilder let artwork: () -> Artwork
    @State private var width: CGFloat = 0
    @Environment(\.displayScale) private var displayScale
    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(spacing: 4) {
                if !plate.header.isEmpty {
                    Text(verbatim: plate.header)
                        .font(.system(.caption, design: .serif, weight: .semibold))
                        .multilineTextAlignment(.center)
                        .accessibilityHidden(true)
                }
                if plate.showsRule {
                    Rectangle()
                        .fill(furnitureInk.opacity(0.55))
                        .frame(height: max(1 / displayScale, width * 0.001))
                        .accessibilityHidden(true)
                }
            }
            .foregroundStyle(furnitureInk)
            .frame(maxWidth: .infinity, minHeight: width * 0.09)

            artwork()
                .frame(maxWidth: .infinity)

            if plate.showsBand {
                VStack(alignment: .leading, spacing: textSize.isAccessibilitySize ? 12 : 8) {
                    ForEach(plate.captions.indices, id: \.self) { index in
                        let caption = plate.captions[index]
                        Text(taggedText(caption))
                            .font(.body)
                            .fixedSize(horizontal: false, vertical: true)
                            .modifier(SelectableWords(isOn: letsCopy))
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                .environment(\.layoutDirection, editionDirection)
                // The reader provides these same lines in its ordered VoiceOver transcript.
                .accessibilityHidden(true)
                .frame(maxWidth: .infinity, minHeight: width * 0.16, alignment: .top)
                .padding(.top, width * 0.022)
            }

            Group {
                if plate.folio != .hidden {
                    Text(verbatim: String(plate.number))
                        .font(.caption.monospacedDigit())
                        .foregroundStyle(furnitureInk)
                        .accessibilityHidden(true)
                }
            }
            .frame(maxWidth: .infinity, minHeight: width * 0.085, alignment: folioAlignment)
            .environment(\.layoutDirection, .leftToRight)
        }
        .padding(.horizontal, width * 0.075)
        .frame(maxWidth: .infinity)
        .foregroundStyle(ink(0x1f1d1a))
        .background(ink(plate.paper.rgb))
        .onGeometryChange(for: CGFloat.self) { proxy in proxy.size.width } action: { width = $0 }
    }

    private var editionDirection: LayoutDirection {
        Locale.Language(identifier: plate.language).characterDirection == .rightToLeft ? .rightToLeft : .leftToRight
    }

    private var folioAlignment: Alignment {
        switch plate.folio {
        case .left: .leading
        case .right: .trailing
        case .center, .hidden: .center
        }
    }

    private func taggedText(_ caption: PublishedStoryCaption) -> AttributedString {
        var text = AttributedString(caption.text)
        text.languageIdentifier = caption.language
        return text
    }

    private var furnitureInk: Color { ink(0x5b544c) }

    private func ink(_ rgb: Int) -> Color {
        Color(.sRGB, red: Double((rgb >> 16) & 255) / 255,
              green: Double((rgb >> 8) & 255) / 255, blue: Double(rgb & 255) / 255)
    }
}

private struct SelectableWords: ViewModifier {
    let isOn: Bool

    func body(content: Content) -> some View {
        if isOn { content.textSelection(.enabled) } else { content }
    }
}
