import Foundation

/// The covers a person sees first, at the sizes the Library's own views draw them, so they can be made ready while the
/// window is still opening.
public struct LibraryFirstScreen: Equatable, Sendable {
    public struct Picture: Equatable, Sendable {
        public let comic: LibraryComic
        /// The longer side it is drawn at, in points.
        public let longEdge: CGFloat
    }

    static let coversOnShelf = 3

    let metrics: LibraryMetrics
    let isShort: Bool
    let textScale: CGFloat
    let isAccessibilitySize: Bool

    public init(metrics: LibraryMetrics, isShort: Bool, textScale: CGFloat, isAccessibilitySize: Bool) {
        self.metrics = metrics
        self.isShort = isShort
        self.textScale = textScale
        self.isAccessibilitySize = isAccessibilitySize
    }

    /// The featured comic's cover, then the first covers of the first shelf.
    public func pictures(featured: LibraryComic?, shelves: [LibraryShelf]) -> [Picture] {
        let hero = featured.map { comic in
            let cover = metrics.hero(for: comic, isShort: isShort, isAccessibilitySize: isAccessibilitySize).cover
            return Picture(comic: comic, longEdge: max(cover.width, cover.height))
        }
        let covers = shelves.first?.items.prefix(Self.coversOnShelf).map { item in
            Picture(comic: item.comic, longEdge: shelfLongEdge(of: item.comic))
        }
        return (hero.map { [$0] } ?? []) + (covers ?? [])
    }

    private func shelfLongEdge(of comic: LibraryComic) -> CGFloat {
        if isAccessibilitySize { return metrics.rowCoverWidth * 1.5 }
        let cover = metrics.shelfCover(of: comic, textScale: textScale)
        return max(cover.width, cover.height)
    }
}
