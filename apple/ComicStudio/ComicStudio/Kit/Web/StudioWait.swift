import Foundation

/// What stands in the studio's place until its page is there (EXPERIENCE § 2.4 and § 4.6.21), and what VoiceOver hears.
public enum StudioWait: Sendable, Equatable {
    /// `standing` is the card's own line: "Drawing, 9 of 12 pages drawn".
    case comic(title: String, standing: String)
    case newComic
    case studio

    /// While the comic is worked on, the line over the tabs and its card count on past the list `comic` comes from. The
    /// list's older count is left out then: "Drawing".
    public init(_ comic: MyComic) {
        self = .comic(title: comic.title, standing: comic.isWorking ? comic.word : comic.standing)
    }

    /// How long it has taken since the person asked.
    public enum Stage: Sendable, CaseIterable {
        case opening
        case long
        /// Longer than one load may take: the person may want to do something about it.
        case slow

        public var startsAfter: TimeInterval {
            switch self {
            case .opening: return 0
            case .long: return StudioWait.isLongAfter
            case .slow: return StudioRecovery.loadLimit
            }
        }

        public var offersTryAgain: Bool { self == .slow }
    }

    /// A page that comes quickly needs no sign that something is happening.
    public static let showsProgressAfter: TimeInterval = 2
    public static let isLongAfter: TimeInterval = 8

    public var title: String {
        switch self {
        case .comic(let title, _): return title
        case .newComic: return "New comic"
        case .studio: return "The studio"
        }
    }

    public var standing: String? {
        guard case .comic(_, let standing) = self else { return nil }
        return standing
    }

    public var announcement: String {
        switch self {
        case .comic(let title, _): return "Opening " + title
        case .newComic: return "Opening a new comic"
        case .studio: return "Opening the studio"
        }
    }

    /// The line under the name.
    public func line(at stage: Stage) -> String {
        switch stage {
        case .opening:
            return "Opening…"
        case .long:
            guard case .comic = self else { return "Still opening." }
            return "Still opening. Your comic is as you left it."
        case .slow:
            return "This is taking longer than usual. Check your connection."
        }
    }
}

/// When a new page of the studio takes the place of the words that say it is opening. A page that has loaded still shows
/// the web's own wait for a moment, and somebody would meet two in a row; so the first one stays until the studio's
/// header is on the page, or a little while for a page that has none, such as New comic or a check.
public struct StudioReveal: Sendable, Equatable {
    public enum Step: Sendable, Equatable {
        case stay
        case show
        case showAfter(TimeInterval)
    }

    public static let patience: TimeInterval = 1.5

    /// False for a page with nothing behind it to wait with.
    private let waitsForHeader: Bool
    /// The page asked for has taken over. What the one before it says no longer counts.
    private var isNewPageThere = false

    public init(waitsForHeader: Bool) {
        self.waitsForHeader = waitsForHeader
    }

    public mutating func pageAsked() { isNewPageThere = false }

    public mutating func pageTookOver() { isNewPageThere = true }

    public var onHeader: Step { waitsForHeader && isNewPageThere ? .show : .stay }

    public var onLoaded: Step { waitsForHeader ? .showAfter(Self.patience) : .show }

    /// The load was stopped on purpose: what has arrived of the page is all there will be.
    public var onStopped: Step { isNewPageThere ? .show : .stay }
}
