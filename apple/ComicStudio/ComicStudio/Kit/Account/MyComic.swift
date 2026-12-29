import Foundation

/// One of the person's own comics, as My comics shows it.
public struct MyComic: Codable, Sendable, Equatable, Identifiable {
    /// The comic's id, a UUID in lower case.
    public let id: String
    public let name: String
    public let updatedAt: Date
    public let isPublic: Bool
    /// The name in its public link, while it has one.
    public let slug: String?
    /// The cover picture's private path; asking for it takes the person's session.
    public let cover: String?
    /// What the listing itself says of a Studio comic's pages, for one without a saved stage.
    public let pages: Int?
    public let drawn: Int?
    public var stage: ComicStage?
    /// What it holds, when it is a series or a collection rather than a comic.
    public var set: ComicSet?
    /// Something in this comic waits for the person: an approval, a question, a plan to read.
    public var needsYou: Bool
    /// Which of them it is, when this version knows it.
    public var attention: ComicAttention?
    /// The Studio is working on it now.
    public var isWorking: Bool

    public init(id: String, name: String, updatedAt: Date, isPublic: Bool = false, slug: String? = nil,
                cover: String? = nil, pages: Int? = nil, drawn: Int? = nil, stage: ComicStage? = nil,
                set: ComicSet? = nil, needsYou: Bool = false, attention: ComicAttention? = nil,
                isWorking: Bool = false) {
        self.id = id
        self.name = name
        self.updatedAt = updatedAt
        self.isPublic = isPublic
        self.slug = slug
        self.cover = cover
        self.pages = pages
        self.drawn = drawn
        self.stage = stage
        self.set = set
        self.needsYou = needsYou
        self.attention = attention
        self.isWorking = isWorking
    }

    public var title: String { AccountUser.filled(name) ?? "Untitled comic" }

    /// Where it stands: "Drawing", "Published", or "Open to see" when the app cannot tell.
    public var word: String {
        if let set { return set.word }
        if let stage { return stage.word }
        return isPublic ? "Published" : "Open to see"
    }

    /// How far along it is, when that is known: "6 of 12 pages drawn".
    public var progress: String? {
        if let set { return set.progress }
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

    /// The two in one line: "Drawing, 9 of 12 pages drawn".
    public var standing: String {
        [word, progress?.replacingOccurrences(of: " · ", with: ", ")].compactMap { $0 }.joined(separator: ", ")
    }

    /// What VoiceOver reads for the card: "Spice Market. Drawing, 9 of 12 pages drawn. Needs you."
    public var spokenLabel: String {
        [title, standing, needsYou ? "Needs you" : nil]
            .compactMap { $0 }.map { $0 + "." }.joined(separator: " ")
    }

    public var isPublished: Bool { stage?.isPublished ?? isPublic }

    /// Its public page, when it is published and has one. A comic that is private again may still carry the name of the
    /// link it had, and a series is not a comic to read.
    public var link: URL? {
        guard isPublic, set == nil else { return nil }
        return slug.flatMap(DreamStreamHosts.publicComicLink)
    }

    /// Whether the Studio's share settings are offered instead: there is something to show, and no link yet.
    public var canStartSharing: Bool {
        link == nil && set == nil && (stage?.drawn ?? drawn ?? 0) > 0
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

/// A series or a collection: it holds comics and has no pages of its own. The rules and the words are the web's
/// (`shared/comic/workspaceActivity.ts`, `components/comicstudio/sets/setsModel.ts`); one that does not read is left out.
public struct ComicSet: Codable, Sendable, Equatable {
    public enum Kind: String, Codable, Sendable {
        case series, collection
    }

    /// How a collection is dressed.
    public enum Wrapper: String, Codable, Sendable {
        case magazine, anthology, treasury, zine
    }

    public let kind: Kind
    public let count: Int
    /// A family shelf, which is a kind of collection.
    public let family: Bool
    public let wrapper: Wrapper?

    private enum CodingKeys: String, CodingKey {
        case kind, count, family, wrapper
    }

    public init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        kind = try values.decode(Kind.self, forKey: .kind)
        count = try values.decode(Int.self, forKey: .count)
        guard (0...100).contains(count) else {
            throw DecodingError.dataCorruptedError(forKey: .count, in: values, debugDescription: "Not a set's count.")
        }
        let isCollection = kind == .collection
        family = isCollection && (try? values.decodeIfPresent(Bool.self, forKey: .family)) == true
        wrapper = isCollection ? try? values.decodeIfPresent(Wrapper.self, forKey: .wrapper) : nil
    }

    /// "Series", "Family shelf", "Magazine", or "Collection" before one had a wrapper.
    public var word: String {
        if kind == .series { return "Series" }
        return family ? "Family shelf" : wrapper?.rawValue.capitalized ?? "Collection"
    }

    /// "3 issues", "4 stories".
    public var progress: String {
        if kind == .series { return ComicStage.plural(count, "issue") }
        return "\(count) \(count == 1 ? "story" : "stories")"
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
