import SwiftUI

/// A tab's name as its masthead sets it: large, black and serif. The heavy rule under it is the screen's own.
struct MastheadTitle: View {
    private let words: String
    @ScaledMetric(relativeTo: .largeTitle) private var size: CGFloat = 53
    @Environment(\.dynamicTypeSize) private var typeSize

    init(_ words: String) {
        self.words = words
    }

    var body: some View {
        Text(words)
            .font(.system(size: size, weight: .black, design: .serif))
            .tracking(-2)
            .foregroundStyle(DSColor.ink)
            .lineLimit(typeSize.isAccessibilitySize ? 2 : 1)
            .minimumScaleFactor(0.6)
            .accessibilityAddTraits(.isHeader)
    }
}
