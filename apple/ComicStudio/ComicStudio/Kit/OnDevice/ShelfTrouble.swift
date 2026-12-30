import Foundation

/// What went wrong with the comics kept on this device when the app opened them, in words that say where they are and
/// that nothing was thrown away: the app only passes over a file it cannot read. `device` is "iPhone", "iPad" or "Mac".
public enum ShelfTrouble: Sendable, Equatable {
    /// Some of them, by how many.
    case unreadable(Int)
    /// All of them: the folder itself did not open.
    case closed

    public func message(device: String) -> String {
        switch self {
        case .unreadable(1):
            return "Couldn’t open 1 comic saved on this \(device). It hasn’t been removed."
        case .unreadable(let count):
            return "Couldn’t open \(count) comics saved on this \(device). They haven’t been removed."
        case .closed:
            return "Couldn’t open the comics saved on this \(device). Close DreamStream and open it again."
        }
    }
}
