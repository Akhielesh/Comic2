import SwiftUI

/// The cover of a comic without a picture: its title in the Library's serif on paper, under a rule. With no title it is
/// plain paper, for a picture that is still on its way.
struct PaperCover: View {
    let title: String?

    static let shape = RoundedRectangle(cornerRadius: 6, style: .continuous)
    /// The fine line round every cover.
    static var edge: some View { shape.strokeBorder(DSColor.ink.opacity(0.16), lineWidth: 1) }

    var body: some View {
        Self.shape.fill(DSColor.paperRaised)
            .overlay(alignment: .topLeading) {
                if let title {
                    GeometryReader { geometry in
                        let width = min(geometry.size.width, geometry.size.height)
                        VStack(alignment: .leading, spacing: width * 0.07) {
                            Rectangle().fill(DSColor.ink).frame(height: 2)
                            Text(title)
                                .font(.system(size: width * Self.size(of: title), weight: .black, design: .serif))
                                .foregroundStyle(DSColor.ink)
                                .minimumScaleFactor(0.5)
                                .lineLimit(6)
                        }
                        .padding(width * 0.09)
                    }
                }
            }
            .overlay { Self.edge }
    }

    /// The letters' size, as a part of the width: smaller for a long word, which would break in the middle otherwise.
    private static func size(of title: String) -> CGFloat {
        let longest = title.split(whereSeparator: \.isWhitespace).map(\.count).max() ?? 1
        return max(0.1, min(0.15, 1.36 / CGFloat(longest)))
    }
}
