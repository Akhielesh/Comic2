import SwiftUI
import UIKit

/// A cover's own colours, soft and without the picture, for the place around a cover that does not fill it. Plain paper
/// for a comic without a cover, and with Increase Contrast.
struct CoverColourField: View {
    private let comic: LibraryComic
    @Environment(\.colorSchemeContrast) private var contrast
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var loaded: Loaded?

    private struct Loaded {
        let comic: String
        let image: UIImage
    }

    init(comic: LibraryComic) {
        self.comic = comic
    }

    private var image: UIImage? {
        CoverColours.ready(comic) ?? (loaded?.comic == comic.id ? loaded?.image : nil)
    }

    var body: some View {
        DSColor.paperRaised
            .overlay {
                if contrast == .standard, let image {
                    Image(uiImage: image)
                        .resizable()
                        .interpolation(.high)
                        .accessibilityIgnoresInvertColors()
                        .transition(.opacity)
                }
            }
            .accessibilityHidden(true)
            .task(id: CoverColours.Attempt(comic: comic, round: LibraryStore.shared.coverRound)) {
                guard CoverColours.ready(comic) == nil, let image = await CoverColours.image(of: comic),
                      !Task.isCancelled else { return }
                withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) {
                    loaded = Loaded(comic: comic.id, image: image)
                }
            }
    }
}

/// Makes the fields off the main thread and keeps the last few, which are small.
@MainActor
enum CoverColours {
    /// One try at the picture; each answer from the catalog starts another, as for the cover itself.
    struct Attempt: Equatable {
        let comic: LibraryComic
        let round: Int
    }

    private static let memory: NSCache<NSString, UIImage> = {
        let memory = NSCache<NSString, UIImage>()
        memory.countLimit = 60
        return memory
    }()

    private static func key(_ comic: LibraryComic) -> NSString {
        (comic.id + "|" + (comic.cover?.absoluteString ?? "")) as NSString
    }

    static func ready(_ comic: LibraryComic) -> UIImage? {
        memory.object(forKey: key(comic))
    }

    static func image(of comic: LibraryComic) async -> UIImage? {
        if let image = ready(comic) { return image }
        // The smallest cover the loader makes is plenty for eight cells a side.
        guard let cover = await CoverImageLoader.shared.image(for: CoverRequest(comic: comic, longEdge: 1, displayScale: 1))
        else { return nil }
        let field = await Task.detached(priority: .userInitiated) { draw(cover) }.value
        if let field { memory.setObject(field, forKey: key(comic)) }
        return field
    }

    nonisolated private static func draw(_ cover: UIImage) -> UIImage? {
        let side = ColourField.sampleSide
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        format.preferredRange = .standard
        let square = CGRect(x: 0, y: 0, width: side, height: side)
        let small = UIGraphicsImageRenderer(size: square.size, format: format).image { _ in cover.draw(in: square) }
        guard let picture = small.cgImage else { return nil }
        var sample = [UInt8](repeating: 255, count: side * side * 4)
        guard withContext(over: &sample, side: side, { $0.draw(picture, in: square) }) != nil,
              var pixels = ColourField(rgba: sample)?.pixels(side: side) else { return nil }
        return withContext(over: &pixels, side: side) { $0.makeImage() }?.map { UIImage(cgImage: $0) }
    }

    /// A picture's bytes as something to draw in or to read: red, green, blue and an unused byte for each pixel.
    nonisolated private static func withContext<Value>(over pixels: inout [UInt8], side: Int,
                                                       _ use: (CGContext) -> Value) -> Value? {
        pixels.withUnsafeMutableBytes { bytes in
            guard let space = CGColorSpace(name: CGColorSpace.sRGB),
                  let context = CGContext(data: bytes.baseAddress, width: side, height: side, bitsPerComponent: 8,
                                          bytesPerRow: side * 4, space: space,
                                          bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
            return use(context)
        }
    }
}
