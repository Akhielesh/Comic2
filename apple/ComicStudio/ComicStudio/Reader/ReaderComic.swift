import SwiftUI

/// What the reader has open.
enum ReaderComic: Equatable {
    case published(PublishedComicLink)
    case own(OwnComic)

    /// Nil for the person's own comic: it has no page on the web, so nothing that needs one is offered for it, and
    /// nothing of it is kept under a public name.
    var link: PublishedComicLink? {
        if case .published(let link) = self { return link }
        return nil
    }

    var slug: String? { link?.slug }

    var own: OwnComic? {
        if case .own(let comic) = self { return comic }
        return nil
    }

    /// The name Read to me is asked for by (`ReadToMeRequest`).
    var readAloudID: String {
        switch self {
        case .published(let link): return link.slug
        case .own(let comic): return Self.readAloudID(of: comic.id.uuidString)
        }
    }

    static func readAloudID(of ownComic: String) -> String { "own." + ownComic.lowercased() }
}

/// One of the person's own comics, and where to open it.
struct OwnComic: Hashable, Sendable {
    let id: UUID
    /// Whose it is. Nobody else's session may read it.
    let person: String
    /// Page 0 is the cover. Nil for where they last were, or the start.
    var page: Int?
    var language: String?
}

private struct ReadsOwnComicKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    /// The words on screen are the person's own comic's: they stay on this device when they are copied. It does not reach
    /// the leaves, which the pager hosts.
    var readsOwnComic: Bool {
        get { self[ReadsOwnComicKey.self] }
        set { self[ReadsOwnComicKey.self] = newValue }
    }
}
