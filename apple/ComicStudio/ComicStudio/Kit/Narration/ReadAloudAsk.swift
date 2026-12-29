import Foundation

/// Read to me, asked for before its comic is open. The reader answers it once that comic's pages are there. It lapses
/// after a short time, so a voice never starts long after the tap.
public struct ReadAloudAsk: Equatable, Sendable {
    public static let lasts: TimeInterval = 30

    public let comic: String
    private let askedAt: Date

    public init(comic: String, now: Date) {
        self.comic = comic
        askedAt = now
    }

    public func isFor(_ comic: String, now: Date) -> Bool {
        self.comic == comic && (0..<Self.lasts).contains(now.timeIntervalSince(askedAt))
    }
}
