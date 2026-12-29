import Foundation

/// Which comics the shelves show, and whether the person said so. A young creator's Library starts with the
/// kids-friendly comics after they sign in; what they then choose stays until they sign out.
public struct LibraryFilterStanding: Codable, Equatable, Sendable {
    public private(set) var filter: LibraryFilter = .all
    /// The account signed in here last, while it is signed in.
    public private(set) var person: String?
    /// Whether that account is a young creator's; nil until the server has said.
    public private(set) var isYoung: Bool?
    /// They have chosen a filter since they signed in.
    public private(set) var hasChosen = false

    public init() {}

    public mutating func choose(_ filter: LibraryFilter) {
        self.filter = filter
        hasChosen = person != nil
    }

    /// Coming in again as the same person changes nothing.
    public mutating func signedIn(_ person: String) {
        guard person != self.person else { return }
        // Somebody else was signed in until now.
        if self.person != nil { signedOut() }
        self.person = person
    }

    public mutating func learned(isYoung: Bool, of person: String) {
        guard person == self.person else { return }
        self.isYoung = isYoung
        if isYoung && !hasChosen { filter = .kidsFriendly }
    }

    /// The person signed out, or their session ended: nothing of theirs stays.
    public mutating func signedOut() {
        self = Self()
    }

    /// The app starts with nobody signed in. Someone who only reads here keeps what they chose.
    public mutating func startedSignedOut() {
        if person != nil { signedOut() }
    }
}
