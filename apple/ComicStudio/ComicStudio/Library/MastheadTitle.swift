import SwiftUI

/// The large name at the top of a tab that has no system title. It grows with the text, and gets a little smaller where
/// it would not fit on its line. The heavy rule under it is the screen's own.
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
            // A single word would break in the middle on a second line, so it gets smaller instead.
            .lineLimit(typeSize.isAccessibilitySize && words.contains(" ") ? 2 : 1)
            .minimumScaleFactor(0.6)
            .accessibilityAddTraits(.isHeader)
    }
}
