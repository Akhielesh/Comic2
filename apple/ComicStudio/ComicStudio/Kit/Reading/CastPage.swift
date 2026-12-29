import Foundation

/// The page that introduces the cast, between the cover and the first page, with the web's own rules for who is on it
/// (shared/comic/finish.ts). It has no number.
public struct CastPage: Equatable, Sendable {
    /// One of the comic's cast as the document has them.
    public struct Member: Sendable {
        public let name: String
        public let tier: String?
        public let kind: String?
        /// The name of their picture in the document, once it is drawn and its size is known.
        public let picture: String?

        public init(name: String, tier: String?, kind: String?, picture: String?) {
            self.name = name
            self.tier = tier
            self.kind = kind
            self.picture = picture
        }
    }

    public struct Figure: Equatable, Sendable {
        public let name: String
        /// The word under the name, in English as the page has it.
        public let role: String
        public let picture: String
    }

    /// What the web calls the page, in its recordings too.
    public static let id = "cast"
    public static let title = "Meet the cast"
    /// Its place among the pages, which are told apart by their numbers. The cover has 0, and `RecapPage` its own.
    public static let place = -1

    static let most = 6

    /// Leads first, then the others in the document's order.
    public let figures: [Figure]

    /// nil where nobody has a picture to show: the book has no such page then.
    public init?(of cast: [Member]) {
        let order = ["lead": 0, "support": 1, "extra": 2]
        let shown = cast.enumerated().compactMap { place, member in
            member.picture.map { (rank: member.tier.flatMap { order[$0] } ?? 3, place: place, member: member, picture: $0) }
        }
        guard !shown.isEmpty else { return nil }
        figures = shown.sorted { ($0.rank, $0.place) < ($1.rank, $1.place) }.prefix(Self.most).map {
            let name = $0.member.name.split(whereSeparator: \.isWhitespace).joined(separator: " ")
            return Figure(name: name.isEmpty ? "Unnamed" : name, role: Self.role(of: $0.member), picture: $0.picture)
        }
    }

    /// The whole page as Read to me says it.
    public var spoken: String { "\(Self.title): \(figures.map(\.name).joined(separator: ", "))." }

    private static func role(of member: Member) -> String {
        switch member.tier {
        case "lead": return "Lead"
        case "extra": return member.kind == "object" || member.kind == "vehicle" ? "Prop" : "Extra"
        default: return member.kind == "animal" ? "Companion" : "Support"
        }
    }
}
