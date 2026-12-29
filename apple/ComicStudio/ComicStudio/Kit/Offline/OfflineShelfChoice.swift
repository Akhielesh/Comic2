import Foundation

/// Whether the Library shows the comics that are kept on this device first: when there is no connection as it comes on
/// screen. What changes while the person looks at it waits until they come to it again, so that no cover moves away
/// from under a finger.
public struct OfflineShelfChoice: Equatable, Sendable {
    public private(set) var isShown = false
    /// The Library is on screen before the app knows about the connection, as when it has just started.
    private var isWaiting = false

    public init() {}

    /// The Library comes on screen. `isOffline` is nil until it is known.
    public mutating func comesOnScreen(isOffline: Bool?) {
        isShown = isOffline ?? false
        isWaiting = isOffline == nil
    }

    /// Only the first answer counts, and only for a Library nobody has touched yet.
    public mutating func learns(isOffline: Bool?) {
        guard isWaiting, let isOffline else { return }
        isShown = isOffline
        isWaiting = false
    }

    public mutating func isTouched() {
        isWaiting = false
    }
}
