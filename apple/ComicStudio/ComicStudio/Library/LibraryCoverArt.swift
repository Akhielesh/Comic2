import SwiftUI

/// A comic's cover, whole, at the bottom of the space it is given, so covers of different shapes stand on one shelf.
/// Until the picture is ready its place is plain paper; a comic without one gets its title set on a paper cover.
struct LibraryCoverArt: View {
    let comic: LibraryComic
    /// The longer side it is drawn at, in points: the picture is decoded for that size.
    let longEdge: CGFloat
    var alignment: Alignment = .bottomLeading
    @Environment(\.displayScale) private var displayScale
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
    }

    private var request: CoverRequest {
        CoverRequest(comic: comic, longEdge: longEdge, displayScale: displayScale)
    }

    private var image: UIImage? {
        if let ready = CoverImageLoader.shared.ready(request) { return ready }
        // While another size loads (a turned iPad, a larger text size) the picture on screen stays.
        return loaded?.comic == comic.id ? loaded?.image : nil
    }

    var body: some View {
        Color.clear
            .overlay(alignment: alignment) {
                if let image {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFit()
                        .accessibilityIgnoresInvertColors()
                        .clipShape(shape)
                        .overlay { edge }
                } else {
                    paperCover
                }
            }
            .accessibilityHidden(true)
            .task(id: Attempt(request: request, round: LibraryStore.shared.coverRound)) {
                let picture = await CoverImageLoader.shared.image(for: request)
                guard !Task.isCancelled else { return }
                if let picture { loaded = Loaded(comic: comic.id, image: picture) }
                hasNoPicture = picture == nil
            }
    }

    private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: 6, style: .continuous) }

    private var edge: some View { shape.strokeBorder(DSColor.ink.opacity(0.16), lineWidth: 1) }

    private var paperCover: some View {
        shape.fill(DSColor.paperRaised)
            .overlay(alignment: .topLeading) {
                if hasNoPicture {
                    GeometryReader { geometry in
                        let width = min(geometry.size.width, geometry.size.height)
                        VStack(alignment: .leading, spacing: width * 0.07) {
                            Rectangle().fill(DSColor.ink).frame(height: 2)
                            Text(comic.title)
                                .font(.system(size: width * 0.15, weight: .black, design: .serif))
                                .foregroundStyle(DSColor.ink)
                                .minimumScaleFactor(0.5)
                                .lineLimit(6)
                        }
                        .padding(width * 0.09)
                    }
                }
            }
            .overlay { edge }
    }
}
