import Foundation

/// Which file of a published cover a place needs. The catalog names the copy that is 1080 pixels wide; the one that is
/// 480 wide lies beside it, a fifth of its bytes and sharp enough for a cover on a shelf.
public enum CoverSize {
    private static let large = "-w1080.webp"
    private static let small = "-w480.webp"

    /// The smaller copy beside `cover`, when it is enough for a cover whose longer side is `pixels` long: 480 pixels are
    /// the shorter side of an upright cover, which is 720 high, and the longer side of a landscape one. nil where only
    /// the cover's own file will do, and for a cover that has no copies.
    public static func smallCopy(of cover: URL, pixels: Int, isLandscape: Bool) -> URL? {
        guard pixels <= (isLandscape ? 480 : 720) else { return nil }
        return smallCopy(of: cover)
    }

    /// The smaller copy beside `cover`, however large it is shown.
    public static func smallCopy(of cover: URL) -> URL? {
        let address = cover.absoluteString
        guard address.hasSuffix(large) else { return nil }
        return URL(string: address.dropLast(large.count) + small)
    }
}
