import SwiftUI

/// One shelf: its title, See all, and its covers side by side; at the accessibility text sizes, one under the other as
/// rows, so no title is cut. A series' title and its See all are one button, which opens the series' own page.
struct LibraryShelfRow: View {
    let shelf: LibraryShelf
    let metrics: LibraryMetrics
    var filter: LibraryFilter = .all
    /// Names this row's covers among the others on screen, for the zoom.
    var place: String
    /// The height of the screen the shelf scrolls into, where it is one of many: then its covers wait until it is near.
    var screen: CGFloat?
    @State private var nearness = NearShelves()
    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .caption) private var textScale: CGFloat = 1

    /// At the accessibility sizes a shelf is as tall as its rows, so it shows the first few and See all the rest.
    private static let rowsShown = 6

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            header
                .padding(.horizontal, metrics.margin)
            if typeSize.isAccessibilitySize {
                VStack(alignment: .leading, spacing: 28) {
                    ForEach(shelf.rows(atMost: Self.rowsShown)) { item in
                        LibraryListRow(item: item, place: coverPlace(item), coverWidth: metrics.rowCoverWidth,
                                       shelf: shelf.kind)
                    }
                }
                .padding(.horizontal, metrics.margin)
            } else {
                covers
            }
        }
        .environment(\.loadsCovers, screen == nil || nearness.isNear)
        .onGeometryChange(for: Bool.self) { [screen] row in
            let frame = row.frame(in: .scrollView(axis: .vertical))
            return NearShelves.isNear(top: frame.minY, bottom: frame.maxY, screen: screen ?? 0)
        } action: { isNear in
            nearness.moved(isNear: isNear)
        }
    }

    private var covers: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            LazyHStack(alignment: .top, spacing: 16) {
                ForEach(shelf.items) { item in
                    LibraryCoverCell(item: item, place: coverPlace(item),
                                     cover: metrics.shelfCover(of: item.comic, textScale: textScale),
                                     shelf: shelf.kind)
                }
            }
            .scrollTargetLayout()
        }
        .contentMargins(.horizontal, metrics.margin, for: .scrollContent)
        .scrollTargetBehavior(.viewAligned)
        .scrollClipDisabled()
    }

    private func coverPlace(_ item: LibraryShelf.Item) -> String { place + "/" + item.id }

    @ViewBuilder private var header: some View {
        if let series = shelf.series {
            SeriesLink(series: series, filter: filter, spoken: shelf.spokenSeeAll, isCollection: shelf.isCollection) { _ in
                titleAndSeeAll
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            }
            .accessibilityInputLabels([shelf.title, shelf.seeAllTitle, "See all"])
            .accessibilityAddTraits(.isHeader)
            .accessibilityIdentifier("shelf.\(shelf.kind.name)")
        } else {
            titleAndSeeAll
        }
    }

    @ViewBuilder private var titleAndSeeAll: some View {
        if typeSize.isAccessibilitySize {
            VStack(alignment: .leading, spacing: 4) {
                title
                seeAll
            }
        } else {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                title
                Spacer(minLength: 0)
                seeAll
            }
        }
    }

    private var title: some View {
        Text(shelf.title)
            .font(.system(.title2, design: .serif, weight: .bold))
            .foregroundStyle(DSColor.ink)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityAddTraits(.isHeader)
    }

    @ViewBuilder private var seeAll: some View {
        if shelf.series != nil {
            seeAllWords
        } else if shelf.offersSeeAll {
            NavigationLink(value: LibraryRoute.shelf(shelf.kind, filter)) {
                seeAllWords
                    .contentShape(Rectangle())
                    .hoverEffect(.highlight)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(shelf.spokenSeeAll)
            .accessibilityInputLabels([shelf.seeAllTitle, shelf.spokenSeeAll])
        }
    }

    /// Never on two lines beside the title, which has the room it needs.
    private var seeAllWords: some View {
        HStack(spacing: 4) {
            Text(shelf.seeAllTitle)
            Image(systemName: "chevron.right").imageScale(.small).accessibilityHidden(true)
        }
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(DSColor.ink)
        .fixedSize(horizontal: !typeSize.isAccessibilitySize, vertical: false)
        .frame(minHeight: 44)
    }
}

/// A cover on a shelf with its title and one line of facts. Every cell on a shelf is the same height, because the
/// row's height is set by the first ones it draws.
private struct LibraryCoverCell: View {
    let item: LibraryShelf.Item
    let place: String
    let cover: CGSize
    let shelf: LibraryShelf.Kind

    var body: some View {
        LibraryComicLink(comic: item.comic, place: place, shelf: shelf, isNext: item.isNext) {
            VStack(alignment: .leading, spacing: 4) {
                LibraryCoverArt(comic: item.comic, longEdge: max(cover.width, cover.height))
                    .frame(width: cover.width, height: cover.height)
                    .libraryZoomSource(item.comic, place: place)
                    .padding(.bottom, 4)
                if shelf == .continueReading {
                    // Its place is kept when the page count is not known, and over an issue nobody has begun, so the
                    // cells stay one height.
                    LibraryProgress(fraction: item.progress ?? 0).opacity(item.progress == nil ? 0 : 1)
                }
                ZStack(alignment: .topLeading) {
                    // The height of a title on two lines and its facts. What a shorter title leaves of it stays under
                    // the facts, not between the two.
                    words(title: Text(verbatim: " "), facts: Text(verbatim: " "), reservesSpace: true)
                        .hidden()
                        .accessibilityHidden(true)
                    words(title: Text(item.comic.title), facts: LibraryFacts(item: item), reservesSpace: false)
                }
            }
            .multilineTextAlignment(.leading)
            .frame(width: cover.width, alignment: .leading)
        }
    }

    private func words(title: Text, facts: some View, reservesSpace: Bool) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            title
                .font(.system(.subheadline, design: .serif, weight: .bold))
                .foregroundStyle(DSColor.ink)
                .lineLimit(2, reservesSpace: reservesSpace)
                // A little smaller rather than cut.
                .minimumScaleFactor(0.85)
            facts
                .font(.caption)
                .foregroundStyle(DSColor.muted)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
    }
}

/// A comic as a row: the cover leading, its words wrapping beside it, and under it at the largest sizes, where a column
/// beside the cover would break words. Search's results and every shelf at the accessibility sizes use it.
struct LibraryListRow: View {
    let item: LibraryShelf.Item
    let place: String
    let coverWidth: CGFloat
    var shelf: LibraryShelf.Kind?
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let layout = typeSize >= .accessibility3
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12))
            : AnyLayout(HStackLayout(alignment: .top, spacing: 14))
        LibraryComicLink(comic: item.comic, place: place, shelf: shelf, isNext: item.isNext) {
            layout {
                LibraryCoverArt(comic: item.comic, longEdge: coverWidth * 1.5, alignment: .topLeading)
                    .frame(width: coverWidth, height: coverHeight)
                    .libraryZoomSource(item.comic, place: place)
                VStack(alignment: .leading, spacing: 4) {
                    Text(item.comic.title)
                        .font(.system(.headline, design: .serif, weight: .bold))
                        .foregroundStyle(DSColor.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    LibraryFacts(item: item)
                        .font(.subheadline)
                        .foregroundStyle(DSColor.muted)
                        // The issue's number comes first, so only a long name loses its end.
                        .lineLimit(item.issue == nil ? nil : typeSize.isAccessibilitySize ? 2 : 1)
                        .fixedSize(horizontal: false, vertical: true)
                    if let style = item.comic.style {
                        Text(style)
                            .font(.subheadline)
                            .foregroundStyle(DSColor.muted)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if let progress = item.progress { LibraryProgress(fraction: progress) }
                }
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private var coverHeight: CGFloat {
        item.comic.isOriginal && item.comic.isLandscape ? coverWidth * 2 / 3 : coverWidth * 1.5
    }
}

/// "15 pages · Rated PG", how far the person is, or which issue of which series it is, after small ink marks for a comic
/// they have read and one that is kept offline. The marks are part of the text, so they grow with it and a shelf's cells
/// stay one height.
struct LibraryFacts: View {
    let item: LibraryShelf.Item

    init(item: LibraryShelf.Item) { self.item = item }

    init(comic: LibraryComic) { item = LibraryShelf.Item(comic: comic) }

    var body: some View {
        let comic = item.comic
        let facts = item.caption ?? comic.facts
        let isRead = LibraryStore.shared.read.contains(comic.id)
        let isKept = OfflineLibrary.shared.state(of: comic.id) == .kept
        // The spaces do not break, so a mark never stands alone at the end of a line.
        (Text(isRead ? Image(systemName: "checkmark.circle") : nil, before: isKept ? "\u{202F}" : "\u{00A0}")
            + Text(isKept ? Image(systemName: "arrow.down.circle.fill") : nil, before: "\u{00A0}") + Text(facts))
            // "Read" by itself would be spoken like the button's.
            .accessibilityLabel([item.spokenFacts, isRead ? "Already read" : nil, isKept ? "Kept offline" : nil]
                .compactMap { $0 }.joined(separator: ". "))
    }
}

private extension Text {
    /// An ink mark and the space after it; nothing at all without one.
    init(_ mark: Image?, before space: String) {
        self = mark.map { Text($0).foregroundStyle(DSColor.ink) + Text(space) } ?? Text(verbatim: "")
    }
}

/// How far through a comic the person is. The words beside it say the same, so it is not read out.
struct LibraryProgress: View {
    let fraction: Double

    var body: some View {
        Capsule()
            .fill(DSColor.controlEdge.opacity(0.4))
            // The track alone is too pale to be seen by everyone; its edge is not.
            .overlay { Capsule().strokeBorder(DSColor.controlEdge, lineWidth: 1) }
            .frame(height: 4)
            .overlay(alignment: .leading) {
                GeometryReader { geometry in
                    Capsule().fill(DSColor.ink).frame(width: max(4, geometry.size.width * fraction))
                }
            }
            .accessibilityHidden(true)
    }
}

/// Covers in even columns that fill the width, for Community comics and See all.
struct LibraryGrid: View {
    let items: [LibraryShelf.Item]
    let metrics: LibraryMetrics
    let place: String
    var shelf: LibraryShelf.Kind?
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        if typeSize.isAccessibilitySize {
            LazyVStack(alignment: .leading, spacing: 28) {
                ForEach(items) { item in
                    LibraryListRow(item: item, place: place + "/" + item.id, coverWidth: metrics.rowCoverWidth,
                                   shelf: shelf)
                }
            }
        } else {
            LazyVGrid(columns: columns, alignment: .leading, spacing: 26) {
                ForEach(items) { item in cell(item) }
            }
        }
    }

    private var columns: [GridItem] {
        Array(repeating: GridItem(.flexible(), spacing: 16, alignment: .topLeading), count: metrics.gridColumns)
    }

    private func cell(_ item: LibraryShelf.Item) -> some View {
        let place = place + "/" + item.id
        let columnWidth = metrics.contentWidth / CGFloat(metrics.gridColumns)
        return LibraryComicLink(comic: item.comic, place: place, shelf: shelf, isNext: item.isNext) {
            VStack(alignment: .leading, spacing: 4) {
                LibraryCoverArt(comic: item.comic, longEdge: columnWidth * 1.5)
                    .aspectRatio(2.0 / 3.0, contentMode: .fit)
                    .libraryZoomSource(item.comic, place: place)
                    .padding(.bottom, 4)
                if let progress = item.progress { LibraryProgress(fraction: progress) }
                Text(item.comic.title)
                    .font(.system(.headline, design: .serif, weight: .bold))
                    .foregroundStyle(DSColor.ink)
                    .fixedSize(horizontal: false, vertical: true)
                LibraryFacts(item: item)
                    .font(.caption)
                    .foregroundStyle(DSColor.muted)
                    .lineLimit(item.issue == nil ? nil : 1)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .topLeading)
        }
    }
}
