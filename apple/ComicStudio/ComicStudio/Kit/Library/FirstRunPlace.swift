import Foundation

/// Where the Library's first-run card stands (EXPERIENCE § 3.1): under the comic of the day, so that a first visit opens
/// with something to read, or first while there is no such comic. It never moves in front of the person: a comic that
/// comes later does not push it down.
public enum FirstRunPlace: Equatable, Sendable {
    case first
    case underFeatured

    /// Nil while the card is not to be seen, which is also until it is known whether there is a comic for the day.
    /// `now` is where it stands already.
    public init?(isShown: Bool, hasFeatured: Bool, hasAnswered: Bool, now: FirstRunPlace?) {
        guard isShown else { return nil }
        if let now {
            self = now
        } else if hasFeatured {
            self = .underFeatured
        } else if hasAnswered {
            self = .first
        } else {
            return nil
        }
    }
}
