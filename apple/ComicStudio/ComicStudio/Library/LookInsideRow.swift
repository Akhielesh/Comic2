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
    @State private var arrived: UIImage?
    @State private var isMissing = false

    private struct Attempt: Equatable {
        let picture: URL
        let round: Int
        let mayLoad: Bool
    }

    /// The longer side a page is decoded for, in pixels: sharp at this size on every screen.
    private static let pixels = 756

    var body: some View {
        let picture = HeldComics.shared.look(at: page.picture) ?? arrived
        let edge = RoundedRectangle(cornerRadius: 6, style: .continuous)
        ZStack {
            DSColor.paperRaised
            if let picture {
                Image(uiImage: picture)
                    .resizable()
                    .accessibilityIgnoresInvertColors()
                    .transition(.opacity)
            } else if isMissing {
                Text("\(page.number)")
                    .font(.headline.monospacedDigit())
                    .foregroundStyle(DSColor.muted)
            }
        }
        .frame(width: height * ratio(of: picture), height: height)
        .clipShape(edge)
        .overlay { edge.strokeBorder(DSColor.ink.opacity(0.16), lineWidth: 1) }
        .accessibilityHidden(true)
        .task(id: Attempt(picture: page.picture, round: round, mayLoad: mayLoad)) {
            guard mayLoad, HeldComics.shared.look(at: page.picture) == nil, arrived == nil else { return }
            let look = await Self.load(page.picture)
            guard !Task.isCancelled else { return }
            if let look { HeldComics.shared.keep(look, at: page.picture) }
            withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) {
                arrived = look
                isMissing = look == nil
            }
        }
    }

    private func ratio(of picture: UIImage?) -> CGFloat {
        guard let size = picture?.size, size.width > 0, size.height > 0 else { return shape }
        return size.width / size.height
    }

    private static func load(_ url: URL) async -> UIImage? {
        guard let file = try? await PublicationContentSource.current.loadGlimpse(url) else { return nil }
        let pixels = pixels
        return await Task.detached(priority: .userInitiated) {
            CoverImageLoader.decode(file, pixels: pixels)
        }.value
    }
}
