import SwiftUI

/// See all: everything on one shelf, in even columns.
struct LibraryShelfPage: View {
    let kind: LibraryShelf.Kind
    let filter: LibraryFilter

    private var store: LibraryStore { .shared }

    var body: some View {
        // What is kept stays listed when the connection returns meanwhile.
        let shelf = LibraryShelves.shelf(kind, in: store.catalog, reading: store.reading, filter: filter,
                                         offline: store.keptOffline, now: Date())
        GeometryReader { geometry in
            let metrics = LibraryMetrics(width: geometry.size.width, isUnderTitle: true)
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    if let shelf {
                        Text(LibraryComic.comicCount(shelf.items.count))
                            .font(.subheadline)
                            .foregroundStyle(DSColor.muted)
                        LibraryGrid(items: shelf.items, metrics: metrics, place: "all/" + kind.name, shelf: kind)
                    } else {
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
        .navigationTitle(shelf?.title ?? "Library")
        .navigationBarTitleDisplayMode(.large)
        .toolbar(.visible, for: .navigationBar)
    }
}
