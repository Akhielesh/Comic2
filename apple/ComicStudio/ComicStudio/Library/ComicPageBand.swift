import SwiftUI

/// How far a comic's page is scrolled. Only the band reads it, so the page itself is not drawn again for every point.
@MainActor
@Observable
final class ComicPageScroll {
    /// The page's scroll view, whose top is the lower edge of the bar.
    nonisolated static let space = "comicPage"

    /// Where the page's top is: zero at rest, below it while the page is pulled down.
    var top: CGFloat = 0
}

/// The band at the top of a comic's page: its cover's colours from the top of the screen, going over into the paper
/// behind the cover (EXPERIENCE § 1.2). It moves with the page and grows when the page is pulled down. No word of the
/// page stands on it. The bar's own ink does, so behind the bar the colours are as light, or as dark, as that ink
/// needs.
///
/// It lies behind the scroll view and not in it: there it would cover the sign that the page is being refreshed.
struct ComicPageBand: View {
    let comic: LibraryComic
    let layout: ComicPageMetrics
    let library: LibraryMetrics
    /// What lies over the page's edges: the status bar and the navigation bar at the top, a camera at the side.
    let insets: EdgeInsets
    let scroll: ComicPageScroll
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let height = layout.bandHeight(under: insets.top)
        let pull = reduceMotion ? 0 : max(0, scroll.top)
        ComicPageBandColours(comic: comic, layout: layout, bar: insets.top, height: height)
            .frame(width: layout.bandWidth(library) + insets.leading + (layout.isSideBySide ? 0 : insets.trailing),
                   height: height)
            .scaleEffect(x: 1, y: 1 + pull / max(1, height), anchor: .top)
            .offset(x: 0, y: min(0, scroll.top) - insets.top)
            .padding(.leading, -insets.leading)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

/// The band as it is at rest. Scrolling moves it and draws nothing of it again.
private struct ComicPageBandColours: View {
    let comic: LibraryComic
    let layout: ComicPageMetrics
    let bar: CGFloat
    let height: CGFloat
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.layoutDirection) private var layoutDirection
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.displayScale) private var displayScale
    @State private var arrived: CoverBandColours.Colours?

    /// Half of a wave, as a gradient's even steps: no edge where a fade begins or ends.
    private static let steps: [Double] = [0, 0.06, 0.2, 0.4, 0.6, 0.8, 0.94, 1]

    var body: some View {
        CoverColourField(comic: comic)
            .environment(\.coverColourEdge, layout.longEdge)
            .overlay(alignment: .top) { veil }
            .overlay(alignment: .bottom) {
                fade(from: .top, to: .bottom).frame(height: min(height, ComicPageMetrics.bandFade))
            }
            .overlay(alignment: .trailing) {
                if layout.bandSideFade > 0 {
                    // A gradient's own points do not turn round with the layout.
                    let isTurned = layoutDirection == .rightToLeft
                    fade(from: isTurned ? .trailing : .leading, to: isTurned ? .leading : .trailing)
                        .frame(width: layout.bandSideFade)
                }
            }
            .task(id: comic.id + "|\(LibraryStore.shared.coverRound)") {
                guard CoverBandColours.shared.ready(comic) == nil else { return }
                let colours = await CoverBandColours.shared.colours(of: comic, longEdge: layout.longEdge,
                                                                    displayScale: displayScale)
                guard let colours, !Task.isCancelled else { return }
                withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) { arrived = colours }
            }
    }

    private func fade(from start: UnitPoint, to end: UnitPoint) -> LinearGradient {
        LinearGradient(colors: Self.steps.map { DSColor.paper.opacity($0) }, startPoint: start, endPoint: end)
    }

    @ViewBuilder private var veil: some View {
        if let colours = CoverBandColours.shared.ready(comic) ?? arrived {
            let share = CoverBandColours.shared.veil(over: Double(bar / max(1, height)), of: colours, comic: comic,
                                                     isDark: colorScheme == .dark)
            VStack(spacing: 0) {
                DSColor.paper.opacity(share).frame(height: bar)
                LinearGradient(colors: Self.steps.reversed().map { DSColor.paper.opacity($0 * share) },
                               startPoint: .top, endPoint: .bottom)
                    .frame(height: ComicPageMetrics.veilFade)
            }
        }
    }
}
