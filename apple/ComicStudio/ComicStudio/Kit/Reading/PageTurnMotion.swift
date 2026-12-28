import Foundation

/// Where one page is during a turn. Lengths are points; a positive offset is to the right, whatever the reading
/// direction.
public struct PageTurnPose: Equatable, Sendable {
    public var offset = 0.0
    /// Rotation about the vertical line at `hinge`, in degrees.
    public var angle = 0.0
    /// The edge the page turns on: 0 is its left edge, 1 its right edge.
    public var hinge = 0.0
    public var scale = 1.0
    public var opacity = 1.0
    /// How dark the shadow over the page is, from 0.
    public var shade = 0.0

    public static let flat = PageTurnPose()

    public init(offset: Double = 0, angle: Double = 0, hinge: Double = 0, scale: Double = 1, opacity: Double = 1,
                shade: Double = 0) {
        self.offset = offset
        self.angle = angle
        self.hinge = hinge
        self.scale = scale
        self.opacity = opacity
        self.shade = shade
    }
}

/// Both pages of a turn at one moment.
public struct PageTurnFrame: Equatable, Sendable {
    public let leaving: PageTurnPose
    public let arriving: PageTurnPose
    public let arrivingIsOnTop: Bool
}

/// The turn's geometry and the rules for a finger on it (§ 5.2, § 5.3). Progress runs from 0 (the old page) to 1 (the
/// new page), for a drag and for an animation alike, so a released page carries on from where the finger left it.
public enum PageTurnMotion {
    /// The web's flip: up to 28 degrees from the spine, with a slight scale.
    static let flipAngle = 28.0
    static let flipScale = 0.96
    static let flipShade = 0.28
    /// A drag past a third of the width turns the page; so does a flick at this speed, in points per second.
    static let commitShare = 1.0 / 3
    static let flickSpeed = 420.0

    /// The direction a page read to its end leaves in: to the left, or to the right in a right-to-left book.
    static func side(rightToLeft: Bool) -> Double {
        rightToLeft ? 1 : -1
    }

    public static func frame(_ rendering: PageTurnRendering, progress: Double, forward: Bool, rightToLeft: Bool,
                             width: Double) -> PageTurnFrame {
        let progress = min(1, max(0, progress))
        let side = side(rightToLeft: rightToLeft)
        switch rendering {
        case .flip:
            // Going back plays the same turn the other way: the earlier page swings in over the one being left.
            let turned = forward ? progress : 1 - progress
            let swinging = PageTurnPose(offset: side * turned * width, angle: side * flipAngle * turned,
                                        hinge: rightToLeft ? 1 : 0)
            let resting = PageTurnPose(scale: flipScale + (1 - flipScale) * turned, shade: flipShade * (1 - turned))
            return forward
                ? PageTurnFrame(leaving: swinging, arriving: resting, arrivingIsOnTop: false)
                : PageTurnFrame(leaving: resting, arriving: swinging, arrivingIsOnTop: true)
        case .slide:
            let travel = (forward ? side : -side) * width
            return PageTurnFrame(leaving: PageTurnPose(offset: travel * progress),
                                 arriving: PageTurnPose(offset: travel * (progress - 1)), arrivingIsOnTop: true)
        case .fade:
            return PageTurnFrame(leaving: .flat, arriving: PageTurnPose(opacity: progress), arrivingIsOnTop: true)
        case .paper, .instant:
            return PageTurnFrame(leaving: .flat, arriving: PageTurnPose(opacity: progress < 1 ? 0 : 1),
                                 arrivingIsOnTop: true)
        }
    }

    /// Whether a finger moving by `translation` points is turning to the next page.
    public static func isForward(translation: Double, rightToLeft: Bool) -> Bool {
        translation * side(rightToLeft: rightToLeft) > 0
    }

    /// How far a turn has come when the finger has moved by `translation` points.
    public static func progress(translation: Double, forward: Bool, rightToLeft: Bool, width: Double) -> Double {
        guard width > 0 else { return 0 }
        let along = translation * side(rightToLeft: rightToLeft) * (forward ? 1 : -1)
        return min(1, max(0, along / width))
    }

    /// Whether a released page turns or springs back. A flick decides by its direction; otherwise the distance does.
    public static func commits(progress: Double, velocity: Double, forward: Bool, rightToLeft: Bool) -> Bool {
        let along = velocity * side(rightToLeft: rightToLeft) * (forward ? 1 : -1)
        if along >= flickSpeed { return progress > 0 }
        if along <= -flickSpeed { return false }
        return progress > commitShare
    }

    /// The offset of a page pulled where there is nothing to turn to: it gives a little, then holds.
    public static func resisted(translation: Double, width: Double) -> Double {
        guard width > 0 else { return 0 }
        let limit = width * 0.18
        let distance = abs(translation)
        return (translation < 0 ? -1 : 1) * limit * (1 - 1 / (distance * 0.55 / limit + 1))
    }
}
