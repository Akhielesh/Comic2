import Foundation

/// How large the Library draws things in the width it has. Nothing is a fixed width: covers grow with the window and
/// with the text.
public struct LibraryMetrics: Equatable, Sendable {
    /// The longest line of running text at the default text size; it grows with the text.
    public static let readableWidth: CGFloat = 620

    public let width: CGFloat
    /// The side margin; shelves scroll under it to the window's edge.
    public let margin: CGFloat

    /// `isUnderTitle` is for a page under the system's large title. The title stays at the window's own margin however
    /// wide the window is, so the page does too.
    public init(width: CGFloat, isUnderTitle: Bool = false) {
        self.width = width
        let isRegular = width >= 650
        if isUnderTitle {
            margin = isRegular ? 20 : 18
        } else {
            margin = max(isRegular ? 32 : 18, (width - 1_240) / 2)
        }
    }

    public var contentWidth: CGFloat { max(0, width - 2 * margin) }
    public var isWide: Bool { contentWidth >= 600 }

    /// The height of the covers on a shelf at the default text size.
    public var coverHeight: CGFloat { isWide ? 252 : 204 }

    /// Even columns of covers, so nothing sits across the fold on iPhone Duo's inner display. Where three would fit, as on
    /// an iPad mini or in half a large iPad, four smaller covers look like a shelf and two would fill the screen.
    public var gridColumns: Int {
        let smallest: CGFloat = 130
        let count = Int((contentWidth + 16) / ((contentWidth < 500 ? smallest : 165) + 16))
        if count == 3 { return (contentWidth - 3 * 16) / 4 >= smallest ? 4 : 2 }
        return max(2, count.isMultiple(of: 2) ? count : count - 1)
    }

    /// The cover of a comic listed as a row, as every shelf is at the accessibility text sizes: a third of a phone, and
    /// no more than that in a wide window, where a third would leave one comic to a screen.
    public var rowCoverWidth: CGFloat { min(180, contentWidth / 3) }

    /// Rows go side by side where there is room for two. At the accessibility text sizes each needs the whole width.
    public func rowColumns(isAccessibilitySize: Bool) -> Int {
        isWide && !isAccessibilitySize ? 2 : 1
    }

    /// The cover beside the words on a comic's own page. All of it shows also in a low window, such as one in Stage
    /// Manager. `height` is the page's own.
    public func pageCoverWidth(isLandscape: Bool, height: CGFloat) -> CGFloat {
        let tallest = max(200, height - 40)
        return min(contentWidth * (isLandscape ? 0.46 : 0.34), tallest * (isLandscape ? 1.5 : 2.0 / 3.0))
    }
}
