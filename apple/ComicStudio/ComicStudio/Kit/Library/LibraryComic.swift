import Foundation

/// A published comic as the Library, its page and Search show it: only what the public catalog says about it. A card
/// never carries who owns a member's comic; only the Studio Originals have a public byline.
public struct LibraryComic: Codable, Hashable, Identifiable, Sendable {
    /// The share slug, the 17 letters and digits of the public link.
    public let id: String
    public let link: URL
    public let title: String
    public let summary: String
    public let creator: String?
    public let rating: String
    /// The art style's name, which is how the Library groups comics; the catalog has no other genre.
    public let style: String?
    /// How many pages were published, when the catalog says so.
    public let pages: Int?
    public let cover: URL?
    public let isLandscape: Bool
    public let readsRightToLeft: Bool
    public let isOriginal: Bool

    public init(id: String, link: URL, title: String, summary: String = "", creator: String? = nil, rating: String,
                style: String? = nil, pages: Int? = nil, cover: URL? = nil, isLandscape: Bool = false,
                readsRightToLeft: Bool = false, isOriginal: Bool = false) {
        self.id = id
        self.link = link
        self.title = title
        self.summary = summary
        self.creator = creator
        self.rating = rating
        self.style = style
        self.pages = pages
        self.cover = cover
        self.isLandscape = isLandscape
        self.readsRightToLeft = readsRightToLeft
        self.isOriginal = isOriginal
    }

    /// The ratings a public surface may show.
    public static let ratings: Set<String> = ["G", "PG", "PG-13"]

    /// The web Library's Kids-friendly rule: G or PG.
    public var isKidsFriendly: Bool { rating == "G" || rating == "PG" }

    /// Checked again whenever a kept copy is read, so nothing the catalog would refuse comes back from the device.
    public var isListable: Bool {
        Self.isSlug(id) && Self.ratings.contains(rating) && !title.isEmpty
            && link.scheme == "https" && link.host == DreamStreamHosts.comicsHost
    }

    /// The width of its cover divided by the height. A member's cover is only known once it has loaded, so its place has
    /// the usual shape and the cover stands in it whole.
    public var coverShape: Double {
        guard isOriginal else { return 2.0 / 3.0 }
        return StudioOriginals.edition(id)?.coverShape ?? (isLandscape ? 1.5 : 2.0 / 3.0)
    }

    /// "15 pages · Rated PG", or the rating alone when the page count is not known.
    public var facts: String {
        guard let pages else { return "Rated " + rating }
        return Self.pageCount(pages) + " · Rated " + rating
    }

    public static func pageCount(_ count: Int) -> String {
        count == 1 ? "1 page" : "\(count) pages"
    }

    public static func comicCount(_ count: Int) -> String {
        count == 1 ? "1 comic" : "\(count) comics"
    }

    public static func isSlug(_ text: String) -> Bool {
        text.utf8.count == 17 && text.utf8.allSatisfy { byte in
            (48...57).contains(byte) || (65...90).contains(byte) || (97...122).contains(byte)
        }
    }
}

/// Which comics the shelves show.
public enum LibraryFilter: String, Codable, CaseIterable, Identifiable, Sendable {
    case all, kidsFriendly

    public var id: Self { self }

    public var title: String {
        switch self {
        case .all: return "All comics"
        case .kidsFriendly: return "Kids-friendly"
        }
    }

    public func includes(_ comic: LibraryComic) -> Bool {
        self == .all || comic.isKidsFriendly
    }
}
