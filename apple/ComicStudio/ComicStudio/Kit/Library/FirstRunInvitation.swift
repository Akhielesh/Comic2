import Foundation

/// The Library's first-run card, which asks a person who has not signed in to make a comic (EXPERIENCE § 3.1). It has
/// one life on a device: used, dismissed or met by somebody signed in, it never comes back.
public struct FirstRunInvitation: Equatable, Sendable {
    public enum Person: Sendable, Equatable {
        /// Not known yet, or a sign-in that is half done.
        case unsettled
        case signedOut
        case signedIn
    }

    public private(set) var isOver: Bool

    public init(isOver: Bool) {
        self.isOver = isOver
    }

    /// Used or dismissed.
    public mutating func end() {
        isOver = true
    }

    /// Somebody who has signed in knows the way, also after signing out again.
    public mutating func meet(_ person: Person) {
        if person == .signedIn { end() }
    }

    public func shows(to person: Person) -> Bool {
        !isOver && person == .signedOut
    }
}
