import Foundation

/// Which of the person's comics My comics shows.
public enum MyComicsFilter: String, CaseIterable, Identifiable, Sendable {
    case all, needsYou, inProgress, published

    public var id: String { rawValue }

    public var title: String {
        switch self {
        case .all: return "All"
        case .needsYou: return "Needs you"
        case .inProgress: return "In progress"
        case .published: return "Published"
        }
    }

    /// A series or a collection that is not published is not a comic in progress: it shows under All.
    public func includes(_ comic: MyComic) -> Bool {
        switch self {
        case .all: return true
        case .needsYou: return comic.needsYou
        case .inProgress: return !comic.isPublished && comic.set == nil
        case .published: return comic.isPublished
        }
    }

    /// What the screen says when no comic matches.
    public var nothing: String {
        switch self {
        case .all: return "No comics yet."
        case .needsYou: return "Nothing needs you right now."
        case .inProgress: return "Nothing in progress right now."
        case .published: return "Nothing published yet."
        }
    }

    /// The filter a window kept, for `person`: it goes on only for the one who chose it. The window may have been closed
    /// when they signed out.
    public func kept(by owner: String, for person: String) -> MyComicsFilter { owner == person ? self : .all }

    /// The filter to go on with when a new comic is begun, so that it is in sight once it is there: a new one is not
    /// published, and does not have to wait for anybody.
    public var takingNewComics: MyComicsFilter {
        includes(MyComic(id: "", name: "", updatedAt: .distantPast)) ? self : .all
    }

    /// A list this short is read at a glance.
    private static let few = 5

    /// Whether the menu is there. One that is on stays, whatever the count, so it can always be turned off.
    public func isOffered(count: Int) -> Bool { self != .all || count > Self.few }
}
