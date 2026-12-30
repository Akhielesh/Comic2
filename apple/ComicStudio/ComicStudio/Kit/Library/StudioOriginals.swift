import Foundation

/// The Studio Originals the web Library lists (shared/comic/originals.ts and originalLooks.ts), with their page counts
/// and art styles. The catalog must agree with a book's page count before it is shown. The titles and synopses are the
/// published ones, so the first launch has a Library to show while the first catalog is on its way; that catalog then
/// replaces them.
public enum StudioOriginals {
    public struct Edition: Equatable, Sendable {
        public let slug: String
        public let title: String
        public let summary: String
        public let pages: Int
        public let style: String
        /// The width of its cover divided by the height.
        public let coverShape: Double
        public let readsRightToLeft: Bool

        public var isLandscape: Bool { coverShape > 1 }
    }

    public static let creator = "DreamStream Studio Originals"

    /// Editions that are not out: never listed, whatever a row says.
    public static let held: Set<String> = ["DSOriginalTide001", "DSOriginalBubl001"]

    public static let editions: [Edition] = [
        Edition(slug: "DSOriginalWest001", title: "West of the Glass Hills",
                summary: "A county mapmaker has until six to finish her western line. A young traveling storyteller "
                    + "brings her a letter the post office keeps returning. Following six picture cards to a moving "
                    + "market, they discover why one place can need two names—and why another needs a date.",
                pages: 20, style: "Western travel poster", coverShape: 1.5, readsRightToLeft: false),
        Edition(slug: "DSOriginalBird001", title: "The Weaver and the Seventh Parrot",
                summary: "Kamali has one day to mend a festival hanging. Six parrots are still there. Everyone "
                    + "remembers the seventh, and nobody agrees on its colour. An old weaver, a quiet neighbour and a "
                    + "child with a white scarf help Kamali discover what her loom can leave open.",
                pages: 20, style: "Indian illustrated folktale", coverShape: 2.0 / 3.0, readsRightToLeft: false),
        Edition(slug: "DSOriginalFox0001", title: "The Fox Who Borrowed Tomorrow",
                summary: "When a repair takes longer than he promised, Rin borrows seven minutes from the valley "
                    + "clock. The debt costs his friend Tala her last breakfast with her father before winter. Now a "
                    + "red sail is disappearing around the bend, and Tala has a shortcut in mind.",
                pages: 15, style: "Ink and wash", coverShape: 0.8, readsRightToLeft: false),
        Edition(slug: "DSOriginalMarg001", title: "The Girl in the Margin",
                summary: "Nao usually holds the viewfinder for her school art club. She wants to enter a drawing "
                    + "under her own name. When her secret portraits of the people beyond the frame go on the wall, "
                    + "one of her subjects asks for a different kind of picture.",
                pages: 30, style: "Black-and-white manga", coverShape: 2.0 / 3.0, readsRightToLeft: true),
        Edition(slug: "DSOriginalNite001", title: "The Night Garden Atlas",
                summary: "On the night before her atlas goes on display, Inez follows an ivory moth through a rooftop "
                    + "garden. To draw its route, she has to reconsider the blue pin she placed beside a lighted "
                    + "window.",
                pages: 15, style: "Botanical cut paper", coverShape: 1.5, readsRightToLeft: false),
        Edition(slug: "DSOriginalPort001", title: "The Harbor That Listened",
                summary: "Jun finally gets the opening solo at Sable Quay’s music festival. When she and Edda, a "
                    + "hard-of-hearing poster artist, collect the market’s sounds, a bread board and a very "
                    + "inconvenient hat make them rethink who gets to give the first beat.",
                pages: 15, style: "Coastal risograph", coverShape: 2.0 / 3.0, readsRightToLeft: false),
        Edition(slug: "DSOriginalTree001", title: "The Last Orchard on Six",
                summary: "On Habitat Six, a failing hatch gives grafting apprentice Nia Sol one afternoon to save the "
                    + "old pear tree where her mother marked her height. The answer is written in six scars beneath "
                    + "its bark.",
                pages: 15, style: "Ligne claire", coverShape: 2.0 / 3.0, readsRightToLeft: false),
        Edition(slug: "DSOriginalNine001", title: "Table Nine Is Missing",
                summary: "Minutes before supper, Mina discovers a table-shaped hole in her family diner. A trail of "
                    + "flour, green footprints, and borrowed flowers leads her around the block to the one guest who "
                    + "could never miss Table Nine.",
                pages: 15, style: "Gouache cartoon", coverShape: 0.635, readsRightToLeft: false),
        Edition(slug: "DSOriginalHats001", title: "Four Letters and a Hat Shop",
                summary: "Bee the tapir wants four painted letters to put a new hat shop on the map. When her window "
                    + "spells NOPE just as Tansy tries the most spectacular hat in town, the shop needs a second "
                    + "answer.",
                pages: 15, style: "Pop-screenprint bubble comedy", coverShape: 2.0 / 3.0, readsRightToLeft: false)
    ]

    private static let bySlug = Dictionary(uniqueKeysWithValues: editions.map { ($0.slug, $0) })

    public static func edition(_ slug: String) -> Edition? { bySlug[slug] }

    /// The Originals in the order of `editions`. The server lists them in an order of its own, and the Library's featured
    /// comic goes by this one, so it would change under the person's finger when the first catalog arrives.
    public static func inOrder(_ comics: [LibraryComic]) -> [LibraryComic] {
        editions.compactMap { edition in comics.first { $0.id == edition.slug } }
            + comics.filter { edition($0.id) == nil }
    }

    /// The Library's first launch, before any catalog has been read. Their covers are in the app.
    public static let firstLaunch: [LibraryComic] = editions.compactMap { edition in
        guard let link = DreamStreamHosts.publicComicLink(edition.slug) else { return nil }
        return LibraryComic(id: edition.slug, link: link, title: edition.title, summary: edition.summary,
                            creator: creator, rating: "PG", style: edition.style, pages: edition.pages,
                            isLandscape: edition.isLandscape, readsRightToLeft: edition.readsRightToLeft,
                            isOriginal: true)
    }
}

extension DreamStreamHosts {
    /// The public link of a published comic: `https://comics.dreamstreamstudio.ai/c/<slug>`.
    public static func publicComicLink(_ slug: String) -> URL? {
        guard LibraryComic.isSlug(slug) else { return nil }
        return URL(string: "https://" + comicsHost + "/c/" + slug)
    }
}
