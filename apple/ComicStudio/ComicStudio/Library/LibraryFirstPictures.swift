import UIKit

/// Starts on the pictures of the Library's first screen while its window is still opening, at the sizes the views then
/// ask for (`LibraryFirstScreen`), so most first frames find them in memory. Nothing waits for them, and only a cover
/// that is not on the device yet uses the network.
@MainActor
enum LibraryFirstPictures {
    private static var hasStarted = false

    static func start(in window: UIWindowScene) {
        guard !hasStarted else { return }
        hasStarted = true
        let size = window.coordinateSpace.bounds.size
        let traits = window.traitCollection
        let store = LibraryStore.shared
        let featured = store.featured
        let shelves = LibraryShelves.home(store.catalog, reading: store.reading, finishedAt: store.finishedAt,
                                          featured: featured?.id, filter: LibraryFilterStore.shared.filter, now: Date())
        let screen = LibraryFirstScreen(
            metrics: LibraryMetrics(width: size.width),
            // About what the clock and the tab bar take, which are not there to ask yet.
            isShort: LibraryMetrics.isShort(height: size.height - 90),
            textScale: UIFontMetrics(forTextStyle: .caption1).scaledValue(for: 1, compatibleWith: traits),
            isAccessibilitySize: traits.preferredContentSizeCategory.isAccessibilityCategory
        )
        for picture in screen.pictures(featured: featured, shelves: shelves) {
            let request = CoverRequest(comic: picture.comic, longEdge: picture.longEdge, displayScale: traits.displayScale)
            Task {
                _ = await CoverImageLoader.shared.image(for: request)
                // The stage the featured cover stands on (`LibraryHero`).
                if picture.comic.id == featured?.id {
                    _ = await CoverBandColours.shared.colours(of: picture.comic, longEdge: picture.longEdge,
                                                              displayScale: traits.displayScale)
                }
            }
        }
    }
}
