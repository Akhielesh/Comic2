import SwiftUI
import UIKit

/// Look inside: the comic's first pages under its synopsis, so a person sees how it is drawn. A tap opens the reader at
/// that page (`ReadingGlance`). The pictures are asked for once the row is nearly on screen, and stay paper until then.
struct LookInsideRow: View {
    let pages: [LookInside.Page]
    /// The width of a page over its height, before its picture is here.
    let shape: Double
    let metrics: LibraryMetrics
    /// The height of the screen the row scrolls into.
    let viewport: CGFloat
    /// Goes up when the pictures that did not come are asked for again.
    let round: Int
    let open: (LookInside.Page) -> Void
    @State private var isNear = false

    var body: some View {
        let ahead = viewport + 120
        VStack(alignment: .leading, spacing: 14) {
            Text("Look inside")
                .font(.system(.title2, design: .serif, weight: .bold))
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier("comic.lookInside")
                .padding(.horizontal, metrics.margin)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(alignment: .top, spacing: 12) {
                    ForEach(pages) { page in
                        Button { open(page) } label: {
                            LookInsidePage(page: page, shape: shape, height: metrics.coverHeight, round: round,
                                           mayLoad: isNear)
                        }
                        .buttonStyle(LibraryCoverButtonStyle())
                        .hoverEffect(.lift)
                        .accessibilityLabel("Page \(page.number)")
                        .accessibilityHint("Opens the reader here.")
                        .accessibilityIdentifier("comic.lookInside.\(page.number)")
                    }
                }
                .scrollTargetLayout()
            }
            .contentMargins(.horizontal, metrics.margin, for: .scrollContent)
            .scrollTargetBehavior(.viewAligned)
            .scrollClipDisabled()
        }
        .onGeometryChange(for: Bool.self) { row in
            row.frame(in: .named(ComicPageScroll.space)).minY < ahead
        } action: { isNearNow in
            if isNearNow { isNear = true }
        }
    }

    /// The row's place while the comic is still being read, so nothing under it moves when it comes.
    static func place(metrics: LibraryMetrics) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Look inside")
                .font(.system(.title2, design: .serif, weight: .bold))
                .fixedSize(horizontal: false, vertical: true)
            Color.clear.frame(height: metrics.coverHeight)
        }
        .hidden()
    }
}

/// One page, whole, at its own shape.
private struct LookInsidePage: View {
    let page: LookInside.Page
    let shape: Double
    let height: CGFloat
    let round: Int
    let mayLoad: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.displayScale) private var displayScale
    @State private var arrived: Arrived?

    /// What came of asking for a page: its picture, or none.
    private struct Arrived {
        let page: LookInside.Page
        let look: UIImage?
    }

    private struct Attempt: Equatable {
        let page: LookInside.Page
        let round: Int
        let mayLoad: Bool
    }

    /// The longer side a page is decoded for, in pixels: sharp at this size on every screen.
    private static let pixels = 756

    var body: some View {
        let arrived = arrived?.page == page ? arrived : nil
        let picture = HeldComics.shared.look(of: page) ?? arrived?.look
        let edge = RoundedRectangle(cornerRadius: 6, style: .continuous)
        ZStack {
            DSColor.paperRaised
            if let picture {
                Image(uiImage: picture)
                    .resizable()
                    .accessibilityIgnoresInvertColors()
                    .transition(.opacity)
            } else if arrived != nil {
                Text("\(page.number)")
                    .font(.headline.monospacedDigit())
                    .foregroundStyle(DSColor.muted)
            }
        }
        .frame(width: height * ratio(of: picture), height: height)
        .clipShape(edge)
        .overlay { edge.strokeBorder(DSColor.ink.opacity(0.16), lineWidth: 1) }
        .accessibilityHidden(true)
        .task(id: Attempt(page: page, round: round, mayLoad: mayLoad)) {
            guard mayLoad, picture == nil else { return }
            if page.letters != nil || page.sheet != nil { HeldComics.shared.startsLetters() }
            let look = await Self.load(page, place: LetterPlace(width: height * shape, height: height, scale: displayScale))
            guard !Task.isCancelled else { return }
            if let look { HeldComics.shared.keep(look, of: page) }
            withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) {
                self.arrived = Arrived(page: page, look: look)
            }
        }
    }

    private func ratio(of picture: UIImage?) -> CGFloat {
        guard let size = picture?.size, size.width > 0, size.height > 0 else { return shape }
        return size.width / size.height
    }

    private static func load(_ page: LookInside.Page, place: LetterPlace) async -> UIImage? {
        let load = PublicationContentSource.current.loadGlimpse
        if let sheet = page.sheet {
            return (try? await SheetPicture.make(sheet, place: place, onlySmall: true, smallPixels: pixels, file: load))
                .map { UIImage(cgImage: $0.small) }
        }
        guard let picture = page.files.first, let file = try? await load(picture) else { return nil }
        if let letters = page.letters {
            // Art without its words is not the page, so its place shows the number instead.
            guard let made = try? await LetteredPicture.make(from: file, letters: letters, place: place, onlySmall: true,
                                                             smallPixels: pixels), made.hasLetters else { return nil }
            return UIImage(cgImage: made.small)
        }
        let pixels = pixels
        return await Task.detached(priority: .userInitiated) {
            CoverImageLoader.decode(file, pixels: pixels)
        }.value
    }
}
