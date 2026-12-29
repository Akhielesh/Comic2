import Foundation

/// A comic the system found for the person, in Spotlight or by its name in Siri and Shortcuts. The system keeps `id` and
/// gives it back when the comic is chosen, perhaps long after.
public enum FoundComic: Hashable, Sendable {
    /// A published comic, by the slug of its public link.
    case published(String)
    /// One of the signed-in person's own, by its id in lower case, as My comics keeps it.
    case own(String)

    private static let published = "published."
    private static let own = "own."

    public var id: String {
        switch self {
        case .published(let slug): return Self.published + slug
        case .own(let id): return Self.own + id
        }
    }

    /// Nil for anything this app did not name itself.
    public init?(id: String) {
        if id.hasPrefix(Self.published) {
            let slug = String(id.dropFirst(Self.published.count))
            guard LibraryComic.isSlug(slug) else { return nil }
            self = .published(slug)
        } else if id.hasPrefix(Self.own), let comic = UUID(uuidString: String(id.dropFirst(Self.own.count))) {
            self = .own(comic.uuidString.lowercased())
        } else {
            return nil
        }
    }

    /// Where choosing it leads.
    public enum Destination: Equatable, Sendable {
        /// The comic's public page, by its slug, as any other link opens it.
        case page(String)
        /// The comic in the open reader, by its slug.
        case readOpenComicAloud(String)
        /// The Studio, as My comics opens the comic.
        case studio(StudioPath)
        /// The tab, which also offers to sign in: nobody is signed in, or the comic is not theirs or is gone.
        case myComics
    }

    /// `own` is the signed-in person's list as far as this device knows it, nil when it does not. `aloud` is Read to me:
    /// a comic of theirs that is published is read from its public page, any other in the Studio, on its reading step.
    public func destination(aloud: Bool, openComic: String?, isSignedIn: Bool, own: [MyComic]?) -> Destination {
        switch self {
        case .published(let slug):
            return Self.reading(slug, aloud: aloud, openComic: openComic)
        case .own(let id):
            guard isSignedIn, let comic = UUID(uuidString: id) else { return .myComics }
            guard let own else { return .studio(.comic(comic, task: aloud ? .read : nil)) }
            guard let known = own.first(where: { $0.id == id }) else { return .myComics }
            if aloud, known.link != nil, let slug = known.slug {
                return Self.reading(slug, aloud: true, openComic: openComic)
            }
            // A series has no pages to read; its issues do.
            return .studio(.comic(comic, task: aloud && known.set == nil ? .read : nil))
        }
    }

    private static func reading(_ slug: String, aloud: Bool, openComic: String?) -> Destination {
        aloud && openComic == slug ? .readOpenComicAloud(slug) : .page(slug)
    }
}
