import CoreGraphics
import SwiftUI
import UIKit

/// The colours behind a cover on its own page, worked out once for each cover and kept while the app runs: they are
/// tiny. They come from whatever size of the cover is here already, away from the main thread; until they are there the
/// page is paper.
@MainActor
final class CoverBandColours {
    static let shared = CoverBandColours()

    struct Colours: Sendable {
        let grid: CoverColourGrid
        let picture: UIImage
    }

    private struct Veil: Hashable {
        let cover: String
        let share: Int
        let isDark: Bool
    }

    private var known: [String: Colours] = [:]
    /// The covers whose colours are being worked out, once for everything that stands behind them.
    private var working: [String: Task<Colours?, Never>] = [:]
    private var veils: [Veil: Double] = [:]
    /// Long enough for any evening in the Library.
    private static let limit = 120

    private init() {}

    /// The colours, if they have been worked out.
    func ready(_ comic: LibraryComic) -> Colours? {
        Self.name(of: comic).flatMap { known[$0] }
    }

    /// From the cover that is in memory, or the one the page itself is loading: `longEdge` is what the page draws it at,
    /// so it is loaded once.
    func colours(of comic: LibraryComic, longEdge: CGFloat, displayScale: CGFloat) async -> Colours? {
        guard let name = Self.name(of: comic) else { return nil }
        if let colours = known[name] { return colours }
        var cover = inMemory(comic)
        if cover == nil {
            let request = CoverRequest(comic: comic, longEdge: longEdge, displayScale: displayScale)
            cover = await CoverImageLoader.shared.image(for: request)
        }
        guard let cover else { return nil }
        if let colours = known[name] { return colours }
        if let running = working[name] { return await running.value }
        let task = Task.detached(priority: .userInitiated) { Self.colours(of: cover) }
        working[name] = task
        let colours = await task.value
        working[name] = nil
        if let colours { keep(colours, as: name) }
        return colours
    }

    /// The smallest copy in memory says as much as the largest.
    private func inMemory(_ comic: LibraryComic) -> UIImage? {
        ([240, 480, 720, 1_080, 1_600] as [CGFloat]).lazy.compactMap { pixels in
            CoverImageLoader.shared.ready(CoverRequest(comic: comic, longEdge: pixels, displayScale: 1))
        }.first
    }

    /// How much paper lies over the colours behind the bar (`CoverColourGrid.veil`).
    func veil(over share: Double, of colours: Colours, comic: LibraryComic, isDark: Bool) -> Double {
        // In sixteenths, so a window that is being resized does not work it out for every point.
        let sixteenths = Int((share * 16).rounded(.up))
        let key = Veil(cover: Self.name(of: comic) ?? "", share: sixteenths, isDark: isDark)
        if let veil = veils[key] { return veil }
        let veil = colours.grid.veil(over: Double(sixteenths) / 16, on: isDark ? .dark : .light)
        veils[key] = veil
        return veil
    }

    private func keep(_ colours: Colours, as name: String) {
        if known.count >= Self.limit {
            known = [:]
            veils = [:]
        }
        known[name] = colours
    }

    /// Nil for a comic without a cover, which has paper there.
    private static func name(of comic: LibraryComic) -> String? {
        comic.isOriginal ? comic.id : comic.cover?.absoluteString
    }

    /// A few milliseconds at most: the cover is drawn small and the rest is arithmetic on that.
    nonisolated private static func colours(of cover: UIImage) -> Colours? {
        guard let cover = cover.cgImage, let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
        let side = 64
        let info = CGImageAlphaInfo.noneSkipLast.rawValue
        guard let small = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4,
                                    space: space, bitmapInfo: info) else { return nil }
        small.interpolationQuality = .medium
        small.draw(cover, in: CGRect(x: 0, y: 0, width: side, height: side))
        guard let drawn = small.data else { return nil }
        let bytes = [UInt8](UnsafeRawBufferPointer(start: drawn, count: side * side * 4))
        let large = CoverColourGrid.pictureSide
        guard let grid = CoverColourGrid(rgbx: bytes, width: side, height: side),
              let canvas = CGContext(data: nil, width: large, height: large, bitsPerComponent: 8,
                                     bytesPerRow: large * 4, space: space, bitmapInfo: info),
              let room = canvas.data else { return nil }
        let pixels = grid.pixels
        pixels.withUnsafeBytes { room.copyMemory(from: $0.baseAddress!, byteCount: $0.count) }
        return canvas.makeImage().map { Colours(grid: grid, picture: UIImage(cgImage: $0)) }
    }
}

private struct CoverColourEdgeKey: EnvironmentKey {
    static let defaultValue: CGFloat = 312
}

extension EnvironmentValues {
    /// The size, in points, at which the screen draws the cover that a `CoverColourField` stands behind, so both wait
    /// for the same picture.
    var coverColourEdge: CGFloat {
        get { self[CoverColourEdgeKey.self] }
        set { self[CoverColourEdgeKey.self] = newValue }
    }
}
