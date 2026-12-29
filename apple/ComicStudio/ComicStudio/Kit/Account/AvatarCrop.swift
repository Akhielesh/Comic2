import Foundation
#if canImport(CoreGraphics)
import CoreGraphics
#endif

/// How a picture of any shape becomes a profile photo: its middle square, always at the same size.
public enum AvatarCrop {
    /// The photo's side, in pixels.
    public static let side = 512
    /// A very long picture is not decoded larger than this. Its square is enlarged instead.
    static let longest = 8_192

    /// The longer side to decode a picture of this shape at, so that its shorter side fills the square.
    public static func longEdge(width: Double, height: Double) -> Int {
        let shorter = min(width, height)
        guard shorter > 0 else { return side }
        return Int(min(Double(longest), (Double(side) * max(width, height) / shorter).rounded(.up)))
    }

    /// Where a decoded picture is drawn, so that its middle covers the square exactly.
    public static func frame(width: Double, height: Double) -> CGRect {
        let whole = Double(side)
        guard width > 0, height > 0 else { return CGRect(x: 0, y: 0, width: whole, height: whole) }
        let scale = whole / min(width, height)
        let size = CGSize(width: width * scale, height: height * scale)
        return CGRect(x: (whole - size.width) / 2, y: (whole - size.height) / 2, width: size.width, height: size.height)
    }
}
