import Foundation

/// Recognizes one partial fold followed by a return to the reader's resting angle.
/// Angles are in degrees, normalized to 180 at fully open. Supply monotonic timestamps.
public struct FoldPageTurn {
    private enum Phase {
        case waiting
        case settling(angle: Double, since: TimeInterval)
        case ready(angle: Double)
        case folding(anchor: Double, lowest: Double, since: TimeInterval)
    }

    private static let minimumRestAngle = 150.0
    private static let restTolerance = 3.0
    private static let settlingTime: TimeInterval = 0.25
    private static let startTravel = 8.0
    private static let turnTravel = 28.0
    private static let returnTolerance = 5.0
    private static let minimumGestureTime: TimeInterval = 0.12
    private static let maximumGestureTime: TimeInterval = 4

    private var phase = Phase.waiting
    private var lastSampleTime: TimeInterval?

    /// Curl amount for the current sample, from flat (0) to fully curled (1).
    public private(set) var progress = 0.0

    /// A change-only sensor can confirm its last observed angle once at this time.
    public var confirmationTime: TimeInterval? {
        guard case let .settling(_, since) = phase else { return nil }
        return since + Self.settlingTime
    }

    public init() {}

    /// Call when the reader loses its context, including manual navigation, resizing or backgrounding.
    public mutating func reset() {
        phase = .waiting
        lastSampleTime = nil
        progress = 0
    }

    /// Returns true once when a deliberate fold returns to its starting position.
    /// Pass false for `canAdvance` when disabled or at the final page.
    public mutating func update(angle: Double?, at time: TimeInterval, canAdvance: Bool) -> Bool {
        guard canAdvance, let angle, angle.isFinite, angle > 90, angle <= 180, time.isFinite else {
            reset()
            return false
        }
        if let lastSampleTime {
            if time < lastSampleTime {
                reset()
                return false
            }
            if time == lastSampleTime { return false }
        }
        lastSampleTime = time

        switch phase {
        case .waiting:
            beginSettling(at: angle, time: time)

        case let .settling(rest, since):
            if angle < Self.minimumRestAngle || abs(angle - rest) > Self.restTolerance {
                beginSettling(at: angle, time: time)
            } else if time >= since + Self.settlingTime {
                phase = .ready(angle: angle)
            }

        case let .ready(anchor):
            if angle > anchor + Self.restTolerance {
                beginSettling(at: angle, time: time)
            } else if anchor - angle >= Self.startTravel {
                phase = .folding(anchor: anchor, lowest: angle, since: time)
                progress = Self.curl(travel: anchor - angle)
            }

        case let .folding(anchor, lowest, since):
            let elapsed = time - since
            if elapsed > Self.maximumGestureTime {
                beginSettling(at: angle, time: time)
            } else if angle >= anchor - Self.returnTolerance {
                let completed = anchor - lowest >= Self.turnTravel && elapsed >= Self.minimumGestureTime
                beginSettling(at: angle, time: time)
                return completed
            } else {
                phase = .folding(anchor: anchor, lowest: min(lowest, angle), since: since)
                progress = Self.curl(travel: anchor - angle)
            }
        }
        return false
    }

    private mutating func beginSettling(at angle: Double, time: TimeInterval) {
        phase = angle >= Self.minimumRestAngle ? .settling(angle: angle, since: time) : .waiting
        progress = 0
    }

    private static func curl(travel: Double) -> Double {
        min(1, max(0, (travel - returnTolerance) / (turnTravel - returnTolerance)))
    }
}
