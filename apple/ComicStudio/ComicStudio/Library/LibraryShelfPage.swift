import SwiftUI

/// See all: everything on one shelf, in even columns. For a series it is what a tap opens while the series' own page
/// cannot be shown, and from the sidebar, so the way to that page is in the bar.
struct LibraryShelfPage: View {
    let kind: LibraryShelf.Kind
    let filter: LibraryFilter

    @Environment(PresentationStack.self) private var presentations

    private var store: LibraryStore { .shared }

    var body: some View {
        // What is kept stays listed when the connection returns meanwhile.
        let shelf = LibraryShelves.shelf(kind, in: store.catalog, reading: store.reading, finishedAt: store.finishedAt,
                                         filter: filter, offline: store.keptOffline, now: Date())
        // This page can be back on screen before the copies have been read, just after the app has started.
        let isKnown = kind != .offline || OfflineLibrary.shared.isOffline != nil
        GeometryReader { geometry in
            let metrics = LibraryMetrics(width: geometry.size.width, isUnderTitle: true)
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    if let shelf {
                        Text(LibraryComic.comicCount(shelf.items.count))
                            .font(.subheadline)
                            .foregroundStyle(DSColor.muted)
                        LibraryGrid(items: shelf.items, metrics: metrics, place: "all/" + kind.name, shelf: kind)
                    } else if isKnown {
                        ContentUnavailableView("These comics aren’t here any more", systemImage: "books.vertical")
                            .frame(maxWidth: .infinity)
                    }
                }
                .padding(.horizontal, metrics.margin)
                .padding(.vertical, 12)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .refreshable {
                CoverImageLoader.shared.forgetMissing()
                await store.refresh(keepingLaterPages: true)
            }
        }
        .background(DSColor.paper.ignoresSafeArea())
        .tint(DSColor.ink)
        .navigationTitle(shelf?.title ?? (isKnown ? "Library" : LibraryShelves.offlineTitle))
        .navigationBarTitleDisplayMode(.large)
        .toolbar(.visible, for: .navigationBar)
        .toolbar {
            if let shelf, let series = shelf.series,
               SeriesWays.way(to: series, filter: filter, over: presentations) == .page {
                ToolbarItem(placement: .primaryAction) {
                    Button(shelf.isCollection ? "Collection page" : "Series page") { presentations.showSeries(series) }
                        .accessibilityHint(shelf.isCollection ? "Shows all stories." : "Shows all issues.")
                        .accessibilityIdentifier("shelf.seriesPage")
                }
            }
        }
    }
}
