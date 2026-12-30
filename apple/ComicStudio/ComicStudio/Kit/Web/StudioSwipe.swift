import Foundation

/// The swipe from the left edge over the Studio (EXPERIENCE.md § 2.4), in points and points a second. At the Studio's
/// start the workspace follows the finger, with the screen it was opened over under it; deeper in the Studio, and with
/// Reduce Motion, the swipe is one step back once the finger lifts.
public enum StudioSwipe {
    /// How far to the left the screen underneath starts, as a part of the width.
    static let underlayShift = 0.3
    /// The part of the width the page has to be past for a finger at rest to let it go.
    static let wayOut = 0.35
    static let flingSpeed = 500.0
    static let returnSpeed = 100.0
    public static let longestLeave = 0.25

    /// Where the page's left edge is: under the finger, and never off the screen's left side.
    public static func offset(finger: Double, width: Double) -> Double {
        min(max(finger, 0), max(width, 0))
    }

    /// Where the screen underneath is: it comes in from the left and arrives as the page leaves.
    public static func underlayOffset(page: Double, width: Double) -> Double {
        -underlayShift * (width - page)
    }

    /// The strength of the shadow at the page's edge, 1 as it sets off and 0 once it has gone.
    public static func shade(page: Double, width: Double) -> Double {
        width > 0 ? min(max(1 - page / width, 0), 1) : 0
    }

    /// Whether the workspace closes when the finger lifts. A finger on its way back never closes it.
    public static func leaves(page: Double, width: Double, velocity: Double) -> Bool {
        if velocity < -returnSpeed { return false }
        return velocity > flingSpeed || page > width * wayOut
    }

    /// How long the page takes for the rest of its way out: no longer than at the finger's speed.
    public static func leaveTime(page: Double, width: Double, velocity: Double) -> Double {
        guard velocity > 0 else { return longestLeave }
        return min(max((width - page) / velocity, 0.1), longestLeave)
    }

    /// Whether a swipe the page did not follow is one step back: a clear move inwards, or a quick one.
    public static func isStepBack(finger: Double, velocity: Double) -> Bool {
        finger > 60 || velocity > flingSpeed
    }
}
