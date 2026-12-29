import SwiftUI

/// A comic's cover, whole, at the bottom of the space it is given, so covers of different shapes stand on one shelf.
/// Until the picture is ready its place is plain paper; a comic without one gets its title set on a paper cover. A cover
/// far from the screen waits (`loadsCovers`).
struct LibraryCoverArt: View {
    let comic: LibraryComic
    /// The longer side it is drawn at, in points: the picture is decoded for that size.
    let longEdge: CGFloat
    var alignment: Alignment = .bottomLeading
    @Environment(\.displayScale) private var displayScale
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.loadsCovers) private var loadsCovers
    @State private var loaded: Loaded?
    @State private var hasNoPicture = false

    private struct Loaded {
        let comic: String
        let image: UIImage
    }

    /// One try at the picture. Each answer from the catalog starts another, so a cover the network did not bring comes
    /// after all; one that is already here is drawn from memory.
    private struct Attempt: Equatable {
        let request: CoverRequest
        let round: Int
        let isNear: Bool
    }

    private var request: CoverRequest {
        CoverRequest(comic: comic, longEdge: longEdge, displayScale: displayScale)
    }

    private var image: UIImage? {
        if let ready = CoverImageLoader.shared.ready(request) { return ready }
        // While another size loads (a turned iPad, a larger text size) the picture on screen stays.
        if let loaded, loaded.comic == comic.id { return loaded.image }
        // The comic's page opens with the cover its shelf has drawn, until its own is there.
        return CoverImageLoader.shared.inMemory(comic)
    }

    var body: some View {
        Color.clear
            .overlay(alignment: alignment) {
                if let image {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFit()
                        .accessibilityIgnoresInvertColors()
                        .clipShape(PaperCover.shape)
                        .overlay { PaperCover.edge }
                        .transition(.opacity)
                } else {
                    PaperCover(title: hasNoPicture ? comic.title : nil)
                }
            }
            .accessibilityHidden(true)
            .task(id: Attempt(request: request, round: LibraryStore.shared.coverRound, isNear: loadsCovers)) {
                guard loadsCovers else { return }
                let isHere = image != nil
                let picture = await CoverImageLoader.shared.image(for: request)
                guard !Task.isCancelled else { return }
                // A picture that comes after its place was on screen comes softly. One that was in memory is drawn
                // already, so scrolling back to it shows it at once.
                withAnimation(isHere || reduceMotion ? nil : .easeOut(duration: 0.2)) {
                    if let picture { loaded = Loaded(comic: comic.id, image: picture) }
                    hasNoPicture = picture == nil
                }
            }
    }
}

private struct LoadsCoversKey: EnvironmentKey {
    static let defaultValue = true
}

extension EnvironmentValues {
    /// Whether covers here ask for their pictures. The ones of a shelf far down the page wait until it is near
    /// (`NearShelves`); one that is in memory is drawn either way.
    var loadsCovers: Bool {
        get { self[LoadsCoversKey.self] }
        set { self[LoadsCoversKey.self] = newValue }
    }
}
