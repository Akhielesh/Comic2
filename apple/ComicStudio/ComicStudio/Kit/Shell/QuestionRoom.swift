import Foundation

/// Whether a screen has room for an alert of its own that comes up some time after the tap that led to it. SwiftUI
/// drops one while anything else lies over the screen or is still leaving it (app-map bug 15); nobody could answer it
/// then, and links would wait for the answer.
public struct QuestionRoom: Equatable, Sendable {
    /// How long a sheet or an alert may take to leave.
    public static let leaving: TimeInterval = 0.7

    /// False while another screen has taken this one's place, such as the reader over the comic's page.
    public var isOnScreen = true
    /// A sheet or a question of the screen's own is up.
    public var showsModal = false
    /// The layer of the presentation stack the screen is in; nil in a tab.
    private var layer: UUID?
    private var movedAt: Date?

    public init() {}

    /// The screen has come up, in this layer.
    public mutating func stands(in own: UUID?) { layer = own }

    /// Whoever asks for something sees the screen, whatever was reported about it before.
    public mutating func asked(under top: UUID?) {
        isOnScreen = true
        layer = top
    }

    /// Something came over the screen, or left it.
    public mutating func moved(now: Date) { movedAt = now }

    /// `top` is the stack's layer on top now, or the one about to be.
    public func isCovered(under top: UUID?) -> Bool {
        !isOnScreen || showsModal || top != layer
    }

    /// How long to wait for what may still be leaving.
    public func pause(now: Date) -> TimeInterval {
        guard let movedAt else { return 0 }
        let elapsed = now.timeIntervalSince(movedAt)
        return (0..<Self.leaving).contains(elapsed) ? Self.leaving - elapsed : 0
    }
}
