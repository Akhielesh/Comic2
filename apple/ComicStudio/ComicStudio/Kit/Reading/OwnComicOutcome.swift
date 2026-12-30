import Foundation

/// What came of asking for the person's own comic.
public enum OwnComicOutcome: Equatable, Sendable, CaseIterable {
    case readable
    /// Only the web's reader can show it.
    case webOnly
    /// There is nothing to show yet, not even a cover.
    case empty
    /// The server does not give this one, and the Studio says why.
    case refused
    case signedOut
    /// No such comic for this person.
    case notFound
    /// The server does not have the way to ask yet.
    case olderServer
    /// It took too long, was busy, or answered with something that cannot be read.
    case failed
    case offline

    /// The code is looked at only for the two kinds of 404; everything else goes by the status.
    public init(_ error: any Error) {
        if error is AccountKeeper.Ending {
            self = .signedOut
        } else if let failure = error as? APIFailure {
            switch failure.status {
            case 400, 403: self = .refused
            case 401: self = .signedOut
            case 404: self = failure.code == "NOT_FOUND" ? .notFound : .olderServer
            default: self = .failed
            }
        } else {
            self = PageLoadProblem(error) == .offline ? .offline : .failed
        }
    }

    /// When the app asked.
    public enum Moment: Sendable, CaseIterable {
        /// The person has tapped Read in the app.
        case opening
        /// The Studio has asked for the reader, and waits for an answer.
        case studio
        /// The comic is open.
        case renewal
    }

    /// What the app does with it (the table in docs/ios/README.md § 2.1 and § 3.4).
    public enum Step: Equatable, Sendable {
        /// The reader shows the comic, or the new version of it.
        case show
        /// The reader says that there are no pages.
        case showEmpty
        /// The Studio opens at its Read tab.
        case openStudio
        /// The reader closes, and the account looks whether the person is still signed in.
        case leave
        /// "This comic couldn’t open", with Try again.
        case sayFailed
        /// The reader says that it needs a connection.
        case sayOffline
        /// The book that is open stays.
        case keep
        /// Only the page or the line that needed it goes without.
        case failPart
        /// The comic was deleted while it was open.
        case sayGone
        /// The Studio is told no, and opens its own reader this time.
        case decline
        /// The Studio is told that the app has no reader, and does not ask again on this page.
        case declineForGood
    }

    public func step(at moment: Moment) -> Step {
        switch (self, moment) {
        case (.readable, _): return .show
        case (.webOnly, .opening), (.refused, .opening), (.notFound, .opening), (.olderServer, .opening):
            return .openStudio
        case (.empty, .opening), (.empty, .renewal): return .showEmpty
        case (.signedOut, .opening), (.signedOut, .renewal): return .leave
        case (.failed, .opening): return .sayFailed
        case (.offline, .opening): return .sayOffline
        case (.olderServer, .studio): return .declineForGood
        case (_, .studio): return .decline
        case (.webOnly, .renewal): return .keep
        case (.notFound, .renewal): return .sayGone
        case (.refused, .renewal), (.olderServer, .renewal), (.failed, .renewal), (.offline, .renewal):
            return .failPart
        }
    }
}
