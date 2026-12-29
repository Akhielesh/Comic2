import Foundation

/// The words for a person's usage (EXPERIENCE § 4.6.24 and § 8.9), the same as the web's. They are all written here, the
/// line about pages too: no text of the server's reaches the screen.
public struct UsageWords: Sendable, Equatable {
    public let pageTitle: String
    /// The row's title, and the one over the figure.
    public let title: String
    /// "62%". Nil when there is none to show.
    public let figure: String?
    /// How much of the gauge is filled, from 0 to 1. Nil without a gauge.
    public let fill: Double?
    /// What else there is to say, one line each.
    public let lines: [String]
    /// The quiet line under it all.
    public let note: String?

    /// Without a standing: nothing has been read yet, and who the words are for is not known.
    public init(_ standing: UsageStanding?, timeZone: TimeZone = .current) {
        var figure: String?
        var fill: Double?
        var lines: [String] = []
        var note: String?
        let isYoung: Bool
        switch standing {
        case nil:
            isYoung = false
            title = "Usage"
        case .ownKey:
            isYoung = false
            title = "Your own key pays for drawings"
            lines = [title]
            note = "Your own keys never use your DreamStream usage."
        case .onTheWeb:
            isYoung = false
            title = "See usage on the web"
        case .noLimit(let young):
            isYoung = young
            title = young ? "Drawing time" : "Usage"
            lines = ["Your account has no usage limit."]
        case .left(let left, let young):
            isYoung = young
            let isUsedUp = left.percent <= 0
            if young {
                title = isUsedUp ? "Drawing time is used up" : "Drawing time left"
                if isUsedUp { lines.append("Ask a grown-up for more") }
            } else {
                title = "Usage left"
                note = "Shared across every studio — chat, comics and more."
            }
            if !(young && isUsedUp) { figure = Self.percent(left.percent) }
            // A sliver stays visible until nothing is left, as on the web.
            fill = isUsedUp ? 0 : min(1, max(0.02, left.percent / 100))
            if !isUsedUp, let pages = left.pages { lines.append(Self.sentence(Self.good(for: pages))) }
            if let resetsAt = left.resetsAt { lines.append("It comes back on \(Self.day(resetsAt, timeZone)).") }
        }
        pageTitle = isYoung ? "Drawing time" : "Usage"
        self.figure = figure
        self.fill = fill
        self.lines = lines
        self.note = note
    }

    /// The web's `formatPctLeft`: rounded down, so it never promises more than there is.
    public static func percent(_ left: Double) -> String {
        guard left.isFinite, left > 0 else { return "0%" }
        return left < 1 ? "<1%" : "\(Int(min(100, left)))%"
    }

    /// The server's own sentence (`friendlyUnitsFor`), from the counts beside it.
    private static func good(for pages: UsagePages) -> String {
        if pages.standard >= 1 { return "about \(ComicStage.plural(pages.standard, "standard comic page")) left" }
        if pages.draft >= 1 { return "enough for about \(ComicStage.plural(pages.draft, "draft page"))" }
        return "a little left for chat and small edits"
    }

    /// "Jan 1", in the person's own time zone, as the web says it.
    private static func day(_ date: Date, _ timeZone: TimeZone) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US")
        formatter.timeZone = timeZone
        formatter.dateFormat = "MMM d"
        return formatter.string(from: date)
    }

    static func sentence(_ words: String) -> String {
        words.prefix(1).uppercased() + words.dropFirst()
    }

    // MARK: How old it is

    /// "Updated 2 minutes ago".
    public static func updated(_ readAt: Date, now: Date) -> String { sentence(age(readAt, now: now)) }

    static func age(_ readAt: Date, now: Date) -> String {
        let minutes = Int(max(0, now.timeIntervalSince(readAt)) / 60)
        if minutes < 1 { return "updated just now" }
        if minutes < 60 { return "updated \(ComicStage.plural(minutes, "minute")) ago" }
        let hours = minutes / 60
        return "updated \(hours < 24 ? ComicStage.plural(hours, "hour") : ComicStage.plural(hours / 24, "day")) ago"
    }

    /// The row's value: "62%", with its age once that is a minute or more.
    public func rowValue(readAt: Date?, now: Date) -> String? {
        guard let figure, let readAt, now.timeIntervalSince(readAt) >= 60 else { return figure }
        return figure + ", " + Self.age(readAt, now: now)
    }

    /// What VoiceOver reads after the title: "62%, updated 2 minutes ago".
    public func spokenValue(readAt: Date, now: Date) -> String {
        let spoken = figure == "<1%" ? "less than 1%" : figure
        return [spoken, Self.age(readAt, now: now)].compactMap { $0 }.joined(separator: ", ")
    }

    /// What VoiceOver hears when a new value has arrived.
    public var announcement: String { pageTitle + " updated" }

    /// Why there is no new value, or none at all.
    public static func problem(hasValue: Bool, isOffline: Bool) -> String {
        if isOffline { return "You’re offline. Connect \(hasValue ? "to update" : "and try again")." }
        return hasValue ? "Couldn’t update." : "Couldn’t read your usage just now."
    }
}
