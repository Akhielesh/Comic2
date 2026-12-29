import Foundation

/// The colours of a cover, reduced to a few and drawn large again without edges: what stands behind the cover on its
/// own page. It is a still, opaque picture, worked out once.
public struct CoverColourGrid: Equatable, Sendable {
    /// The colours kept along each side.
    public static let side = 8
    /// The pixels along each side of the picture made from them. It has no edges, so it can be drawn at any size.
    public static let pictureSide = 64

    /// The two papers, as the greys of `Paper` and `Ink` (EXPERIENCE § 9.1, K1).
    public enum Paper: Sendable {
        case light, dark

        var paper: Double { self == .light ? 255 : 10 }
        var ink: Double { self == .light ? 10 : 250 }
    }

    /// Red, green and blue, 0 to 255, row by row from the top.
    let cells: [SIMD3<Double>]

    /// From a small copy of the cover, four bytes a pixel (red, green, blue and one that is not used), row by row from
    /// the top. Nil when it is smaller than the grid, or not as large as it says.
    public init?(rgbx: [UInt8], width: Int, height: Int) {
        guard width >= Self.side, height >= Self.side, rgbx.count == width * height * 4 else { return nil }
        var sums = [SIMD3<Double>](repeating: .zero, count: Self.side * Self.side)
        var counts = [Double](repeating: 0, count: Self.side * Self.side)
        for y in 0..<height {
            for x in 0..<width {
                let cell = (y * Self.side / height) * Self.side + x * Self.side / width
                let pixel = (y * width + x) * 4
                sums[cell] += SIMD3(Double(rgbx[pixel]), Double(rgbx[pixel + 1]), Double(rgbx[pixel + 2]))
                counts[cell] += 1
            }
        }
        cells = zip(sums, counts).map { $0 / $1 }
    }

    /// The colours at the size of `pictureSide`, going over into one another.
    var picture: [SIMD3<Double>] {
        let weights = Self.weights
        // Along the rows first, then down the columns.
        var wide = [SIMD3<Double>](repeating: .zero, count: Self.side * Self.pictureSide)
        for row in 0..<Self.side {
            for (x, weight) in weights.enumerated() {
                wide[row * Self.pictureSide + x] = weight.reduce(.zero) {
                    $0 + cells[row * Self.side + $1.cell] * $1.share
                }
            }
        }
        return weights.flatMap { weight in
            (0..<Self.pictureSide).map { x in
                weight.reduce(SIMD3<Double>.zero) { $0 + wide[$1.cell * Self.pictureSide + x] * $1.share }
            }
        }
    }

    /// `picture` as bytes, four a pixel, the last one 255.
    public var pixels: [UInt8] {
        picture.flatMap { colour in
            [colour.x, colour.y, colour.z].map { UInt8(min(255, max(0, $0.rounded()))) } + [255]
        }
    }

    /// How much of each cell goes into each pixel along one side: a cubic B-spline, which has no visible steps.
    private static let weights: [[(cell: Int, share: Double)]] = (0..<pictureSide).map { index in
        let place = (Double(index) + 0.5) / Double(pictureSide) * Double(side) - 0.5
        let first = Int(place.rounded(.down))
        let t = place - Double(first)
        let shares = [
            (1 - t) * (1 - t) * (1 - t) / 6,
            (3 * t * t * t - 6 * t * t + 4) / 6,
            (-3 * t * t * t + 3 * t * t + 3 * t + 1) / 6,
            t * t * t / 6
        ]
        // The edge colours go on past the edge.
        return shares.enumerated().map { (min(side - 1, max(0, first - 1 + $0.offset)), $0.element) }
    }

    // MARK: The bar over it

    /// How much paper lies over the colours behind the bar, from 0 to 1, so the bar's ink reads at 4.5:1 on them. The
    /// clock, Back, Share and More are drawn there in the page's ink, whatever the cover's colours are. `share` is the
    /// part of the band that is behind the bar.
    public func veil(over share: Double, on paper: Paper) -> Double {
        let rows = min(Self.pictureSide, max(1, Int((share * Double(Self.pictureSide)).rounded(.up))))
        // Every other pixel says enough: neighbours are almost the same.
        let picture = picture
        let behind = stride(from: 0, to: rows * Self.pictureSide, by: 2).map { picture[$0] }
        let ink = Self.lightness(SIMD3(repeating: paper.ink))
        let sheet = SIMD3(repeating: paper.paper)
        func reads(under veil: Double) -> Bool {
            behind.allSatisfy { colour in
                let light = Self.lightness(colour * (1 - veil) + sheet * veil)
                return (max(light, ink) + 0.05) / (min(light, ink) + 0.05) >= 4.5
            }
        }
        // More paper always reads better, so the least that is enough is found by halving.
        var tooLittle = -1
        var enough = Self.veilSteps
        while enough - tooLittle > 1 {
            let middle = (enough + tooLittle) / 2
            if reads(under: Double(middle) / Double(Self.veilSteps)) { enough = middle } else { tooLittle = middle }
        }
        return Double(enough) / Double(Self.veilSteps)
    }

    private static let veilSteps = 50

    /// Relative luminance, as WCAG counts it.
    private static func lightness(_ colour: SIMD3<Double>) -> Double {
        func linear(_ value: Double) -> Double {
            let part = value / 255
            return part <= 0.04045 ? part / 12.92 : pow((part + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * linear(colour.x) + 0.7152 * linear(colour.y) + 0.0722 * linear(colour.z)
    }
}
