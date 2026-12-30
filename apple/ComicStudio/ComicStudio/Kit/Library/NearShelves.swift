import Foundation

/// Which of a page's shelves ask for their covers: the ones a person can reach with the next swipe. Every shelf keeps
/// its height from the start, so a place in the page can be found again; only the pictures wait.
public struct NearShelves: Equatable, Sendable {
    /// How far from the visible part a shelf may be, in heights of it.
    static let reach = 2.0

    /// Whether the shelf has been near. It stays so: the covers of a shelf that was scrolled away do not go.
    public private(set) var isNear = false

    public init() {}

    /// - Parameters:
    ///   - top: The shelf's upper edge, measured from the upper edge of the visible part.
    ///   - bottom: Its lower edge, measured the same way.
    ///   - screen: The height of the visible part. Before it has one, no shelf is near.
    public static func isNear(top: Double, bottom: Double, screen: Double) -> Bool {
        screen > 0 && bottom >= -reach * screen && top <= (1 + reach) * screen
    }

    public mutating func moved(isNear: Bool) {
        if isNear { self.isNear = true }
    }
}
