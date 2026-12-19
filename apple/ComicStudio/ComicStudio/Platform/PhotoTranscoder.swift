import Foundation
import ImageIO
import UniformTypeIdentifiers

/// Turns a picked photo into a JPEG no larger than it needs to be, off the main actor. The picture is decoded at most
/// `longEdge` pixels on its longer side (smaller pictures keep their size), turned upright from its orientation tag,
/// and written fresh, so camera details such as location (EXIF and GPS) never leave with it. Used by the Debug editor's
/// photo panels (1600 pixels, quality 0.82) and, from P9, the studio's `media.pick` (2048 pixels).
enum PhotoTranscoder {
    enum Failure: Error, Equatable {
        /// The bytes are not a picture ImageIO can read.
        case unreadableImage
        /// The picture was read but could not be written as a JPEG.
        case encodingFailed
    }

    /// The JPEG for `data`, made on a background task. `longEdge` is in pixels (at least 1); `quality` runs from 0 (the
    /// smallest file) to 1 (the best picture) and is kept within that range. Cancelling the calling task cancels the
    /// wait, not ImageIO's work in progress.
    static func jpeg(from data: Data, longEdge: Int, quality: Double) async throws -> Data {
        let edge = max(1, longEdge)
        let level = min(max(quality, 0), 1)
        let work = Task.detached(priority: .userInitiated) {
            try PhotoTranscoder.transcode(data, longEdge: edge, quality: level)
        }
        return try await withTaskCancellationHandler {
            try await work.value
        } onCancel: {
            work.cancel()
        }
    }

    private static func transcode(_ data: Data, longEdge: Int, quality: Double) throws -> Data {
        try Task.checkCancellation()
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: longEdge
        ]
        guard let source = CGImageSourceCreateWithData(data as CFData, nil), CGImageSourceGetCount(source) > 0,
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
            throw Failure.unreadableImage
        }
        try Task.checkCancellation()
        let output = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(
            output as CFMutableData, UTType.jpeg.identifier as CFString, 1, nil
        ) else {
            throw Failure.encodingFailed
        }
        // Only the pixels and the quality: none of the source's properties are copied.
        CGImageDestinationAddImage(destination, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
        guard CGImageDestinationFinalize(destination), output.length > 0 else {
            throw Failure.encodingFailed
        }
        return output as Data
    }
}
