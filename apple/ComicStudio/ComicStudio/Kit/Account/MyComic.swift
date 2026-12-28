import Foundation

/// One of the person's own comics, as My comics shows it.
public struct MyComic: Codable, Sendable, Equatable, Identifiable {
    /// The comic's id, a UUID in lower case.
    public let id: String
    public let name: String
    public let updatedAt: Date
    public let isPublic: Bool
    /// The cover picture's private path; asking for it takes the person's session.
    public let cover: String?
    /// What the listing itself says of a Studio comic's pages, for one without a saved stage.
    public let pages: Int?
    public let drawn: Int?
    public var stage: ComicStage?
    /// Something in this comic waits for the person: an approval, a question, a plan to read.
    public var needsYou: Bool
    /// The Studio is working on it now.
    public var isWorking: Bool

    public init(id: String, name: String, updatedAt: Date, isPublic: Bool = false, cover: String? = nil,
                pages: Int? = nil, drawn: Int? = nil, stage: ComicStage? = nil, needsYou: Bool = false,
                isWorking: Bool = false) {
        self.id = id
        self.name = name
        self.updatedAt = updatedAt
        self.isPublic = isPublic
        self.cover = cover
        self.pages = pages
        self.drawn = drawn
        self.stage = stage
        self.needsYou = needsYou
        self.isWorking = isWorking
    }

    public var title: String { AccountUser.filled(name) ?? "Untitled comic" }

    /// Where it stands: "Drawing", "Published", or "Open to see" when the app cannot tell.
    public var word: String {
        if let stage { return stage.word }
        return isPublic ? "Published" : "Open to see"
    }

    /// How far along it is, when that is known: "6 of 12 pages drawn".
    public var progress: String? {
        if let stage { return stage.progress }
        guard let pages, let drawn else { return nil }
        return pages == 0 ? "No pages planned yet" : ComicStage.pagesDrawn(min(drawn, pages), of: pages)
    }

    /// "edited 3 minutes ago", in the web's steps, never in the future.
    public func edited(now: Date) -> String {
        let minutes = Int(max(0, now.timeIntervalSince(updatedAt)) / 60)
        guard minutes >= 1 else { return "edited just now" }
        if minutes < 60 { return "edited \(ComicStage.plural(minutes, "minute")) ago" }
        let hours = minutes / 60
        if hours < 24 { return "edited \(ComicStage.plural(hours, "hour")) ago" }
        let days = hours / 24
        if days == 1 { return "edited yesterday" }
        if days < 7 { return "edited \(days) days ago" }
        if days < 30 { return days < 14 ? "edited last week" : "edited \(days / 7) weeks ago" }
        if days < 365 { return days < 60 ? "edited last month" : "edited \(days / 30) months ago" }
        return days < 730 ? "edited last year" : "edited \(days / 365) years ago"
    }

    /// What VoiceOver reads for the card: "Spice Market. Drawing, 9 of 12 pages drawn. Needs you."
    public var spokenLabel: String {
        let standing = [word, progress?.replacingOccurrences(of: " · ", with: ", ")].compactMap { $0 }
        return [title, standing.joined(separator: ", "), needsYou ? "Needs you" : nil]
            .compactMap { $0 }.map { $0 + "." }.joined(separator: " ")
    }

    /// The Studio page that opens it.
    public var studioPath: String { "/?view=studio&id=\(id)" }

    /// What needs the person first, then the newest edit; the same order each time for equal dates.
    public static func ordered(_ comics: [MyComic]) -> [MyComic] {
        comics.sorted { a, b in
            if a.needsYou != b.needsYou { return a.needsYou }
            if a.updatedAt != b.updatedAt { return a.updatedAt > b.updatedAt }
            return a.id < b.id
        }
    }
}

/// Dates as the data API writes them: "2026-12-20T09:41:07.123456+00:00", with or without the fraction.
enum ServerDate {
    static func read(_ text: String) -> Date? {
        // Foundation reads three digits of a fraction, not Postgres' six; a card needs whole seconds only.
        let whole = text.replacingOccurrences(of: #"\.\d+"#, with: "", options: .regularExpression)
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime]
        return formatter.date(from: whole)
    }
}

/// When My comics reads its list again.
public enum MyComicsRefresh {
    /// Coming back within this long of the last read shows the kept list without a new one.
    public static let fresh: TimeInterval = 30

    public static func isDue(lastRead: Date?, now: Date) -> Bool {
        guard let lastRead else { return true }
        let age = now.timeIntervalSince(lastRead)
        return age < 0 || age > fresh
    }
}
