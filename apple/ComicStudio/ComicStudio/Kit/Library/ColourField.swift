import Foundation

/// A picture's own colours without the picture: eight by eight averages, which flow into each other. It is what a cover
/// stands on where it does not fill its place.
public struct ColourField: Equatable, Sendable {
    private static let cells = 8
    /// The picture is read at this many pixels a side.
    public static let sampleSide = 64

    /// Red, green and blue of each cell, row by row.
    private let colours: [Double]

    /// `rgba` is the picture squeezed into a square of `sampleSide`, four bytes a pixel, row by row.
    public init?(rgba: [UInt8]) {
        let side = Self.sampleSide, cells = Self.cells, block = side / cells
        guard rgba.count == side * side * 4 else { return nil }
        var sums = [Double](repeating: 0, count: cells * cells * 3)
        for row in 0..<side {
            for column in 0..<side {
                let cell = (row / block * cells + column / block) * 3
                let pixel = (row * side + column) * 4
                for channel in 0..<3 { sums[cell + channel] += Double(rgba[pixel + channel]) }
            }
        }
        colours = sums.map { $0 / Double(block * block) }
    }

    /// The field as `side` by `side` opaque pixels, four bytes each. A curve through the cells, because plain scaling
    /// would show each of them as a diamond.
    public func pixels(side: Int) -> [UInt8] {
        let cells = Self.cells
        let weights = (0..<side).map { Self.weights(at: (Double($0) + 0.5) / Double(side) * Double(cells) - 0.5) }
        // Along the rows first, then down the columns.
        var rows = [Double](repeating: 0, count: cells * side * 3)
        for row in 0..<cells {
            for column in 0..<side {
                for (cell, weight) in weights[column] {
                    for channel in 0..<3 {
                        rows[(row * side + column) * 3 + channel] += weight * colours[(row * cells + cell) * 3 + channel]
                    }
                }
            }
        }
        var pixels = [UInt8](repeating: 255, count: side * side * 4)
        for row in 0..<side {
            for column in 0..<side {
                for channel in 0..<3 {
                    var value = 0.0
                    for (cell, weight) in weights[row] { value += weight * rows[(cell * side + column) * 3 + channel] }
                    pixels[(row * side + column) * 4 + channel] = UInt8(min(255, max(0, value.rounded())))
                }
            }
        }
        return pixels
    }

    /// The cubic B-spline's four cells around `position`; past the edge the last cell goes on.
    private static func weights(at position: Double) -> [(cell: Int, weight: Double)] {
        let start = position.rounded(.down), t = position - start
        let values = [(1 - t) * (1 - t) * (1 - t), 3 * t * t * t - 6 * t * t + 4,
                      -3 * t * t * t + 3 * t * t + 3 * t + 1, t * t * t]
        return values.enumerated().map { index, value in
            (min(cells - 1, max(0, Int(start) - 1 + index)), value / 6)
        }
    }
}
