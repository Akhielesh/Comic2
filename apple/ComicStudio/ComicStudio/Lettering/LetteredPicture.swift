#if canImport(ComicKit)
import ComicKit
#endif
import CoreGraphics
import Foundation
import ImageIO

/// A page's art with its letters painted into it, so everything that shows a page shows one picture: turning it, a
/// spread, zooming, the scrubber. Letters never come after the art, or without it.
struct LetteredPicture: @unchecked Sendable {
    /// The page at the size of its place; nil when only the small copy was asked for.
    let picture: CGImage?
    let small: CGImage
    /// False when the letters, or the page as a whole, could not be drawn. The pictures are the art alone then.
    let hasLetters: Bool
    /// Where the panels are on a page that was drawn whole.
    var panels: [SheetDrawing.Panel] = []
    /// Where the balloons and captions are that the app has lettered on it.
    var lines: [LetterDrawing.Line] = []

    enum Problem: Error { case noPicture }

    /// The longest side of the small copy.
    static let smallPixels = 480

    /// Draws the page, or only its small copy, whose longest side is `smallPixels`. It throws only when there is no art
    /// to show, or nobody waits any more.
    static func make(from file: Data, letters: LetterSource, place: LetterPlace, onlySmall: Bool = false,
                     smallPixels: Int = Self.smallPixels, engine: LetterEngine = .shared) async throws -> LetteredPicture {
        let source = try ArtSource(file)
        let plan = await engine.plan(letters, aspect: source.aspect, shownWidth: place.shownWidth(aspect: source.aspect))
        try Task.checkCancellation()
        return try await Task.detached(priority: .userInitiated) {
            try autoreleasepool { try draw(source, plan: plan, place: place, onlySmall: onlySmall, smallPixels: smallPixels) }
        }.value
    }

    /// The art as it came: a page that needs nothing more, or all there is of one that could not be drawn (`isPage` false).
    /// ImageIO makes it at the size asked for, already decoded, so showing it costs the main thread nothing. Without
    /// `pixels` there is only the small copy.
    static func art(from file: Data, pixels: Int? = nil, smallPixels: Int = Self.smallPixels,
                    isPage: Bool = true) async throws -> LetteredPicture {
        try await Task.detached(priority: .userInitiated) {
            let source = try ArtSource(file)
            return LetteredPicture(picture: try pixels.map(source.picture), small: try source.picture(longestSide: smallPixels),
                                   hasLetters: isPage)
        }.value
    }

    private static func draw(_ source: ArtSource, plan: LetterEngine.Plan?, place: LetterPlace, onlySmall: Bool,
                             smallPixels: Int) throws -> LetteredPicture {
        let smallSize = small(aspect: source.aspect, side: smallPixels)
        let full = onlySmall ? smallSize : place.pixels(aspect: source.aspect)
        let art = try source.picture(longestSide: max(full.width, full.height))
        guard let plan else {
            let small = try onlySmall ? art : source.picture(longestSide: smallPixels)
            return LetteredPicture(picture: onlySmall ? nil : art, small: small, hasLetters: false)
        }
        // A page without words in this language is its art, as sharp as it came.
        let hasWords = !plan.drawing.commands.isEmpty
        let picture = try hasWords
            ? sheet(full, over: art) { LetterPainter.paint(plan.drawing, with: plan.faces, in: $0) } : art
        let lines = plan.drawing.lines
        if onlySmall { return LetteredPicture(picture: nil, small: picture, hasLetters: true, lines: lines) }
        return LetteredPicture(picture: picture, small: try sheet(smallSize, over: picture), hasLetters: true, lines: lines)
    }

    static func small(aspect: Double, side: Int) -> (width: Int, height: Int) {
        let other = max(1, Int((Double(side) * min(aspect, 1 / aspect)).rounded()))
        return aspect < 1 ? (other, side) : (side, other)
    }

    /// `picture` at another size, with whatever `paint` puts on it, in the colours of the art.
    static func sheet(_ size: (width: Int, height: Int), over picture: CGImage,
                      paint: (CGContext) -> Void = { _ in }) throws -> CGImage {
        let own = picture.colorSpace.flatMap { $0.model == .rgb && $0.supportsOutput ? $0 : nil }
        // Art without holes stays without: such a picture costs less to show.
        let isOpaque = [CGImageAlphaInfo.none, .noneSkipFirst, .noneSkipLast].contains(picture.alphaInfo)
        let pixel = (isOpaque ? CGImageAlphaInfo.noneSkipFirst : .premultipliedFirst).rawValue | CGBitmapInfo.byteOrder32Little.rawValue
        guard let space = own ?? CGColorSpace(name: CGColorSpace.sRGB),
              let context = CGContext(data: nil, width: size.width, height: size.height, bitsPerComponent: 8,
                                      bytesPerRow: 0, space: space, bitmapInfo: pixel) else { throw Problem.noPicture }
        context.interpolationQuality = .high
        context.draw(picture, in: CGRect(x: 0, y: 0, width: size.width, height: size.height))
        paint(context)
        guard let result = context.makeImage() else { throw Problem.noPicture }
        return result
    }
}

/// A page's art file, read at the size it is needed.
struct ArtSource: @unchecked Sendable {
    private let source: CGImageSource
    /// Its width over its height, the right way up.
    let aspect: Double

    init(_ file: Data) throws {
        guard let source = CGImageSourceCreateWithData(file as CFData, nil),
              let facts = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = (facts[kCGImagePropertyPixelWidth] as? NSNumber)?.doubleValue,
              let height = (facts[kCGImagePropertyPixelHeight] as? NSNumber)?.doubleValue,
              width > 0, height > 0 else { throw LetteredPicture.Problem.noPicture }
        self.source = source
        // The four last of the eight ways a picture can lie in its file have it on its side.
        let isOnItsSide = ((facts[kCGImagePropertyOrientation] as? NSNumber)?.intValue ?? 1) > 4
        aspect = isOnItsSide ? height / width : width / height
    }

    /// Never larger than it came.
    func picture(longestSide: Int) throws -> CGImage {
        guard let picture = CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: longestSide
        ] as CFDictionary) else { throw LetteredPicture.Problem.noPicture }
        return picture
    }
}
