import SwiftUI

/// A comic's own colours, for behind its cover: the cover reduced to a few colours that go over into one another. It is
/// a still, opaque picture, so nothing blurs while the page scrolls. Plain paper without a cover, with Increase
/// Contrast and with Smart Invert.
struct CoverColourField: View {
    let comic: LibraryComic
    @Environment(\.colorSchemeContrast) private var contrast
    @Environment(\.accessibilityInvertColors) private var invertsColours
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.displayScale) private var displayScale
    @Environment(\.coverColourEdge) private var longEdge
    @State private var arrived: Arrived?

    private struct Arrived {
        let comic: String
        let picture: UIImage
    }

    init(comic: LibraryComic) {
        self.comic = comic
    }

    var body: some View {
        let picture = CoverBandColours.shared.ready(comic)?.picture
            ?? arrived.flatMap { $0.comic == comic.id ? $0.picture : nil }
        ZStack {
            DSColor.paper
            if let picture, contrast != .increased, !invertsColours {
                Image(uiImage: picture)
                    .resizable()
                    .interpolation(.high)
                    .transition(.opacity)
            }
        }
        .accessibilityHidden(true)
        // As the cover itself: one that the network did not bring is asked for again once the Library has answered.
        .task(id: comic.id + "|\(LibraryStore.shared.coverRound)") {
            let cache = CoverBandColours.shared
            guard cache.ready(comic) == nil,
                  let colours = await cache.colours(of: comic, longEdge: longEdge, displayScale: displayScale),
                  !Task.isCancelled else { return }
            withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) {
                arrived = Arrived(comic: comic.id, picture: colours.picture)
            }
        }
    }
}
