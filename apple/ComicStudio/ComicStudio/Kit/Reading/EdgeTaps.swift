import Foundation

/// Tells two single taps at the side of the page from a double tap there (§ 5.2). The first tap never waits: it turns
/// the page at once, and a second one that belongs to it takes the turn back and brings the panel under it closer. A
/// double tap that began in the middle is one also when its second tap lands just over the line, at the side.
public struct EdgeTaps: Equatable, Sendable {
    /// When and where a finger came down: seconds on the clock of the touches, and points on the screen.
    public struct Tap: Equatable, Sendable {
        public var time: Double
        public var x: Double
        public var y: Double

        public init(time: Double, x: Double, y: Double) {
            self.time = time
            self.x = x
            self.y = y
        }

        /// Whether `other` came so soon after this one, and so near, that the two are a double tap.
        fileprivate func isPaired(with other: Tap) -> Bool {
            let wait = other.time - time
            return wait >= 0 && wait <= EdgeTaps.longestWait && hypot(other.x - x, other.y - y) <= EdgeTaps.reach
        }
    }

    static let longestWait = 0.3
    static let reach = 40.0
    /// Somebody who has tapped this shortly before is turning one page after the other, and goes on doing so.
    static let pause = 0.6

    private var last: Tap?
    /// The last tap was the first in a while, at a place where a double tap means something.
    private var mayBecomeDouble = false
    /// The last tap in the middle, if a second one may belong to it.
    private var middle: Tap?

    public init() {}

    /// Whether `tap` is the second half of a double tap.
    public func completes(_ tap: Tap) -> Bool {
        mayBecomeDouble && last?.isPaired(with: tap) == true
    }

    /// A tap has done what a single one does. `opens`: a second one would do something else here than the same again.
    public mutating func tapped(_ tap: Tap, opens: Bool) {
        mayBecomeDouble = opens && !isInRun(tap)
        last = tap
    }

    /// Whether `tap`, at the side, is the second half of a double tap that began in the middle.
    public func completesInMiddle(_ tap: Tap) -> Bool {
        middle?.isPaired(with: tap) == true
    }

    /// A finger has come down in the middle. In a quick run at the side it only missed, and the run goes on.
    public mutating func touchedMiddle(_ tap: Tap) {
        guard isInRun(tap) else {
            middle = tap
            return
        }
        middle = nil
        tapped(tap, opens: false)
    }

    private func isInRun(_ tap: Tap) -> Bool {
        last.map { tap.time - $0.time <= Self.pause } ?? false
    }
}
