import SwiftUI

/// The large name at the top of a tab that has no system title. It grows with the text, and gets a little smaller where
/// it would not fit on its line.
struct MastheadTitle: View {
    private let words: String
    @ScaledMetric(relativeTo: .largeTitle) private var size: CGFloat = 53

    init(_ words: String) {
        self.words = words
    }

    var body: some View {
        Text(words)
            .font(.system(size: size, weight: .black, design: .serif))
            .tracking(-2)
            .foregroundStyle(DSColor.ink)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .accessibilityAddTraits(.isHeader)
    }
}
