import Foundation

/// When a comic comes out, in the words of the app: the day as the app writes days, in the person's own time zone, and
/// the time as their device writes it.
public struct ReleaseWords: Sendable {
    private let date: Date
    private let zone: TimeZone
    private let locale: Locale

    /// `locale` is the device's: it says whether a day has 12 hours or 24.
    public init(_ date: Date, in zone: TimeZone = .autoupdatingCurrent, locale: Locale = .autoupdatingCurrent) {
        self.date = date
        self.zone = zone
        self.locale = locale
    }

    /// "Out Friday, December 18 at 6:00 PM".
    public var out: String { "Out \(day) at \(time)" }

    /// "Arrives Fri, Dec 18", for a row.
    public var arrives: String { "Arrives " + words("EEE, MMM d") }

    /// "Arrives Friday, December 18 at 6:00 PM", for VoiceOver.
    public var spokenArrival: String { "Arrives \(day) at \(time)" }

    /// "Issue 4 arrives Fri, Dec 18", after the issue before it.
    public func arrival(ofIssue number: Int) -> String { "Issue \(number) arrives " + words("EEE, MMM d") }

    /// "Issue 4 arrives Friday, December 18 at 6:00 PM", for VoiceOver.
    public func spokenArrival(ofIssue number: Int) -> String { "Issue \(number) arrives \(day) at \(time)" }

    private var day: String { words("EEEE, MMMM d") }

    private var time: String {
        let formatter = DateFormatter()
        formatter.locale = locale
        formatter.timeZone = zone
        formatter.dateStyle = .none
        formatter.timeStyle = .short
        return formatter.string(from: date)
    }

    private func words(_ format: String) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US")
        formatter.timeZone = zone
        formatter.dateFormat = format
        return formatter.string(from: date)
    }

    /// How long until `date`, for the one wait of a page that is open; nil when the time has come.
    public static func wait(until date: Date, now: Date) -> TimeInterval? {
        let wait = date.timeIntervalSince(now)
        return wait > 0 ? wait : nil
    }

    /// Where a comic stands on its own page.
    public enum Stage: CaseIterable, Sendable {
        case comingSoon
        /// Its minute has come by this device's clock, and the server has said that it is not out yet.
        case almostHere
        case outNow

        /// `heldBack`: the date of which the server last said that it is still to come. Nothing but another date takes
        /// that back.
        public init(release: Date, now: Date, heldBack: Date?) {
            guard release <= now else {
                self = .comingSoon
                return
            }
            self = heldBack == release ? .almostHere : .outNow
        }

        var words: String {
            switch self {
            case .comingSoon: return "Coming soon"
            case .almostHere: return "Almost here"
            case .outNow: return "Out now"
            }
        }
    }

    /// Under the button, while a comic is almost here.
    public static let almost = "It opens in a moment. Try again shortly."

    /// "Coming soon", and which issue it is of what.
    public static func heading(_ stage: Stage, issue: Int?, of series: String?) -> String {
        guard let issue, let series else { return stage.words }
        return "\(stage.words) · Issue \(issue) of \(series)"
    }
}
