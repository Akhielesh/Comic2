import Foundation

/// How a comic's own page is laid out in the room it has: the cover over its words on iPhone, beside them where the
/// window is wide, and the band of the cover's colours that stands behind it (EXPERIENCE § 1.2).
public struct ComicPageMetrics: Equatable, Sendable {
    /// The room between the bar and the cover.
    public static let topSpace: CGFloat = 12
    /// The room between the cover and the words beside it.
    public static let gap: CGFloat = 36
    /// Over this much of its end the band goes over into the paper.
    public static let bandFade: CGFloat = 140
    /// Under the bar the band is as light, or as dark, as the bar's own ink needs; over this much it takes its colours.
    public static let veilFade: CGFloat = 70

    public let isSideBySide: Bool
    public let cover: CGSize
    /// The words, the buttons and the cover are in the middle; at the accessibility sizes they start at the margin.
    public let isCentred: Bool

    /// `height` is the page's own, between the bars.
    public init(_ library: LibraryMetrics, height: CGFloat, isLandscape: Bool, isAccessibilitySize: Bool) {
        isSideBySide = library.isWide && !isAccessibilitySize
        isCentred = !isSideBySide && !isAccessibilitySize
        let shape: CGFloat = isLandscape ? 1.5 : 2.0 / 3.0
        guard !isSideBySide else {
            let width = library.pageCoverWidth(isLandscape: isLandscape, height: height)
            cover = CGSize(width: width, height: width / shape)
            return
        }
        // An iPhone SE is this short: the smaller cover keeps Read on its first screen under a title of two lines.
        let isShort = height < 600
        var width: CGFloat = isLandscape ? (isShort ? 280 : 330) : (isShort ? 176 : 208)
        width = min(width, library.contentWidth)
        // The words are large then, and come first: the cover leaves them more than half of the screen.
        if isAccessibilitySize { width = min(width, max(120, height * 0.4) * shape) }
        cover = CGSize(width: width, height: width / shape)
    }

    /// The cover's longer side: its picture is decoded for that size.
    public var longEdge: CGFloat { max(cover.width, cover.height) }

    /// How far the band reaches down, from the top of the screen. `bar` is the height of everything over the page.
    /// It ends behind the lower part of the cover, so the title under it stands on plain paper.
    public func bandHeight(under bar: CGFloat) -> CGFloat {
        bar + Self.topSpace + cover.height * 0.8
    }

    /// How wide the band is: the whole page, or only the cover's side, so no word ever stands on it.
    public func bandWidth(_ library: LibraryMetrics) -> CGFloat {
        isSideBySide ? library.margin + cover.width + Self.gap : library.width
    }

    /// Beside the words the band has no edge of its own: it goes over into the paper across most of the cover.
    public var bandSideFade: CGFloat { isSideBySide ? Self.gap + cover.width * 0.75 : 0 }
}
