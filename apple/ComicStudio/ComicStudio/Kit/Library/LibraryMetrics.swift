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

    /// A comic's place on a shelf: every cover as high as the others and as wide as its own shape. The covers grow with
    /// the text up to half as large again.
    public func shelfCover(of comic: LibraryComic, textScale: CGFloat) -> CGSize {
        let height = coverHeight * min(textScale, 1.5)
        return CGSize(width: height * comic.coverShape, height: height)
    }

    /// How the comic the Library opens with is laid out.
    public struct Hero: Equatable, Sendable {
        /// Its words are under the cover, not beside it.
        public let isStacked: Bool
        public let cover: CGSize
        /// On a phone a portrait cover stands on a stage as wide as the page, so it opens the Library as large as a
        /// landscape one.
        public let stageHeight: CGFloat?
    }

    /// Whether the Library has as little height as on an iPhone SE, between the clock and the tab bar.
    public static func isShort(height: CGFloat) -> Bool { height < 640 }

    /// In a short window the stage is lower, so that Read stays above the tab bar.
    public func hero(for comic: LibraryComic, isShort: Bool, isAccessibilitySize: Bool) -> Hero {
        let shape = CGFloat(comic.coverShape)
        func cover(width: CGFloat) -> CGSize { CGSize(width: width, height: width / shape) }
        if isWide && !isAccessibilitySize {
            return Hero(isStacked: false, cover: cover(width: contentWidth * (shape > 1 ? 0.5 : 0.28)), stageHeight: nil)
        }
        if shape > 1 {
            return Hero(isStacked: true, cover: cover(width: min(520, contentWidth)), stageHeight: nil)
        }
        if isAccessibilitySize {
            return Hero(isStacked: true, cover: cover(width: min(220, contentWidth * 0.66)), stageHeight: nil)
        }
        let stage: CGFloat = isShort ? 240 : 292
        let height = stage - 32
        return Hero(isStacked: true, cover: CGSize(width: height * shape, height: height), stageHeight: stage)
    }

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
