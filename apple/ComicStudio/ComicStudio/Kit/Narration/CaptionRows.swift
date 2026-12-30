import Foundation

/// How a line longer than its place in Read to me's bar moves along with the voice: by whole rows, so that the row being
/// read stands on top, and the last rows end at the bottom. The recordings carry no word times, so the row is worked out
/// from how much of the line has been said.
public struct CaptionRows: Equatable, Sendable {
    /// How many rows the line has, and how many of them its place shows.
    public let count: Int
    public let visible: Int
    /// The height of a row, and how far the words can move.
    private let pitch: Double
    private let travel: Double

    /// Nil when the whole line shows, and before it has been laid out. `one` and `two` are the heights of the line cut
    /// to one row and to two: scripts differ in how tall they stand, and rows may have space between them.
    public init?(height: Double, one: Double, two: Double, place: Double) {
        let pitch = two - one
        guard pitch > 1, one > 0, place > 0, height - place > pitch / 4 else { return nil }
        count = 1 + Int(((height - one) / pitch).rounded())
        // A row of which only a sliver is cut off counts as shown.
        visible = max(1, 1 + Int(((place - one) / pitch + 0.1).rounded(.down)))
        guard count > visible else { return nil }
        self.pitch = pitch
        travel = height - place
    }

    /// The row on top once `share` of the line has been said, from 0 for the first.
    public func top(share: Double?) -> Int {
        Self.top(share: share ?? 0, rows: count, visible: visible)
    }

    /// The last row is about half full as a rule. Without that the words would run ahead of the voice, and a row that has
    /// gone can no longer be read, while one that is late still shows the next below it.
    static func top(share: Double, rows: Int, visible: Int) -> Int {
        guard share.isFinite, rows > visible else { return 0 }
        let said = Int(min(max(share, 0), 1) * (Double(rows) - 0.5))
        return min(said, rows - visible)
    }

    /// Where a scroll view puts the words so that this row is on top: the point, as a part of the height, that it lines up
    /// in the words and in their place.
    public func anchor(top: Int) -> Double {
        guard top > 0 else { return 0 }
        return top >= count - visible ? 1 : min(1, Double(top) * pitch / travel)
    }
}
