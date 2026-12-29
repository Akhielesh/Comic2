import Foundation
import ImageIO
import UniformTypeIdentifiers

/// Turns a picked photo into a JPEG no larger than it needs to be, off the main actor. The picture is decoded at most
/// `longEdge` pixels on its longer side (smaller pictures keep their size), turned upright from its orientation tag,
/// and written fresh, so camera details such as location (EXIF and GPS) never leave with it. A drawing with a see-through
/// background gets white paper under it, since a JPEG has none. Used by the Debug editor's photo panels (1600 pixels,
/// quality 0.82), the Studio's `media.pick` (`studioLongEdge`, `studioQuality`) and the profile photo.
enum PhotoTranscoder {
    enum Failure: Error, Equatable {
        /// The bytes are not a picture ImageIO can read.
        case unreadableImage
        /// The picture was read but could not be written as a JPEG.
        case encodingFailed
    }

    /// What the Studio gets: enough for a full page, and small enough to hand over twenty at once.
    static let studioLongEdge = 2048
    static let studioQuality = 0.85
    static let avatarQuality = 0.85

    /// The JPEG for `data`, made on a background task. `longEdge` is in pixels (at least 1); `quality` runs from 0 (the
    /// smallest file) to 1 (the best picture) and is kept within that range. Cancelling the calling task cancels the
    /// wait, not ImageIO's work in progress.
    static func jpeg(from data: Data, longEdge: Int, quality: Double) async throws -> Data {
        let edge = max(1, longEdge)
        let level = min(max(quality, 0), 1)
        return try await inBackground { try transcode(data, longEdge: edge, quality: level) }
    }

    /// The JPEG for a profile photo: the middle square of the picture in `data`, always `AvatarCrop.side` pixels a side.
    static func avatarJPEG(from data: Data) async throws -> Data {
        try await inBackground {
            let source = CGImageSourceCreateWithData(data as CFData, nil)
            guard let source, let facts = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
                  let width = (facts[kCGImagePropertyPixelWidth] as? NSNumber)?.doubleValue,
                  let height = (facts[kCGImagePropertyPixelHeight] as? NSNumber)?.doubleValue else {
                throw Failure.unreadableImage
            }
            let image = try decode(source, longEdge: AvatarCrop.longEdge(width: width, height: height))
            return try encode(square(of: image), quality: avatarQuality)
        }
    }

    private static func inBackground(_ make: @escaping @Sendable () throws -> Data) async throws -> Data {
        let work = Task.detached(priority: .userInitiated) { try make() }
        return try await withTaskCancellationHandler {
            try await work.value
        } onCancel: {
            work.cancel()
        }
    }

    /// The Studio's JPEG for the picture in the file at `url`, made on the calling thread: only for a caller already off
    /// the main one, such as an item provider whose file is gone once its handler returns. The file is decoded straight
    /// to its final size, so a large photo never sits in memory whole.
    static func studioJPEG(fromFileAt url: URL) throws -> Data {
        try write(CGImageSourceCreateWithURL(url as CFURL, nil), longEdge: studioLongEdge, quality: studioQuality)
    }

    private static func transcode(_ data: Data, longEdge: Int, quality: Double) throws -> Data {
        try write(CGImageSourceCreateWithData(data as CFData, nil), longEdge: longEdge, quality: quality)
    }

    private static func write(_ source: CGImageSource?, longEdge: Int, quality: Double) throws -> Data {
        try encode(onWhite(decode(source, longEdge: longEdge)), quality: quality)
    }

    private static func decode(_ source: CGImageSource?, longEdge: Int) throws -> CGImage {
        try Task.checkCancellation()
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: longEdge
        ]
        guard let source, CGImageSourceGetCount(source) > 0,
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
            throw Failure.unreadableImage
        }
        return image
    }

    private static func encode(_ image: CGImage, quality: Double) throws -> Data {
        try Task.checkCancellation()
        let output = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(
            output as CFMutableData, UTType.jpeg.identifier as CFString, 1, nil
        ) else {
            throw Failure.encodingFailed
        }
        // Only the pixels and the quality: none of the source's properties are copied.
        CGImageDestinationAddImage(destination, image,
                                   [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
        guard CGImageDestinationFinalize(destination), output.length > 0 else {
            throw Failure.encodingFailed
        }
        return output as Data
    }

    /// The picture on white paper when it has a see-through part; otherwise itself.
    private static func onWhite(_ image: CGImage) -> CGImage {
        switch image.alphaInfo {
        case .none, .noneSkipFirst, .noneSkipLast: return image
        default: break
        }
        return drawn(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height),
                     width: image.width, height: image.height) ?? image
    }

    /// The middle of the picture, on white paper where it is see-through.
    private static func square(of image: CGImage) throws -> CGImage {
        let frame = AvatarCrop.frame(width: Double(image.width), height: Double(image.height))
        guard let square = drawn(image, in: frame, width: AvatarCrop.side, height: AvatarCrop.side) else {
            throw Failure.encodingFailed
        }
        return square
    }

    private static func drawn(_ image: CGImage, in frame: CGRect, width: Int, height: Int) -> CGImage? {
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
              let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
                                      bytesPerRow: 0, space: space,
                                      bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        context.interpolationQuality = .high
        context.setFillColor(CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: width, height: height))
        context.draw(image, in: frame)
        return context.makeImage()
    }
}
