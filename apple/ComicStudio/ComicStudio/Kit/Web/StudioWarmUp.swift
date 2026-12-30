import Foundation

/// Whether the studio's process is started before anybody opens the studio, so that its page has less to wait for
/// (EXPERIENCE § 6.1). A script that does nothing starts it. No page is loaded: there is no address, no cookie and no
/// request.
public struct StudioWarmUp: Sendable, Equatable {
    /// The first screen, or the one left after a sign-in, has settled by then.
    public static let settlesAfter: TimeInterval = 2
    /// For so long after the system said that memory is short, nothing is started that nobody has asked for.
    public static let memoryPause: TimeInterval = 10 * 60

    public var isSignedIn: Bool
    /// The studio's page is there or on its way: its process runs.
    public var hasPage: Bool
    /// It was started already, and nothing has ended it.
    public var isWarm: Bool
    public var isInBackground: Bool
    public var isLowPower: Bool
    /// When the system last said that memory is short.
    public var memoryWasShort: Date?

    public init(isSignedIn: Bool, hasPage: Bool, isWarm: Bool, isInBackground: Bool, isLowPower: Bool,
                memoryWasShort: Date?) {
        self.isSignedIn = isSignedIn
        self.hasPage = hasPage
        self.isWarm = isWarm
        self.isInBackground = isInBackground
        self.isLowPower = isLowPower
        self.memoryWasShort = memoryWasShort
    }

    public func isDue(at now: Date) -> Bool {
        guard isSignedIn, !hasPage, !isWarm, !isInBackground, !isLowPower else { return false }
        guard let memoryWasShort else { return true }
        return now.timeIntervalSince(memoryWasShort) >= Self.memoryPause
    }
}
