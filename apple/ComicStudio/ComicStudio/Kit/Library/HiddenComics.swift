import Foundation

/// The comics a person asked not to be shown, kept on this device only. A hidden comic leaves the shelves, Search and
/// what the reader offers next; its link still opens it.
public struct HiddenComics: Equatable, Sendable {
    /// The title is kept so the list can be read without a connection, and after the comic has left the catalog.
    public struct Entry: Codable, Hashable, Identifiable, Sendable {
        public let id: String
        public let title: String

        public init(id: String, title: String) {
            self.id = id
            self.title = title
        }
    }

    /// The one hidden last comes first.
    public private(set) var entries: [Entry]

    public init() {
        entries = []
    }

    /// What was kept, checked again; anything unreadable hides nothing.
    public init(kept data: Data?) {
        let kept = data.flatMap { try? JSONDecoder().decode([Entry].self, from: $0) } ?? []
        var seen = Set<String>()
        entries = kept.filter { LibraryComic.isSlug($0.id) && !$0.title.isEmpty && seen.insert($0.id).inserted }
    }

    public var kept: Data? { try? JSONEncoder().encode(entries) }

    public var ids: Set<String> { Set(entries.map(\.id)) }

    /// Every comic the app leaves out: the ones hidden here by hand, and those of the creators the person has blocked.
    public func ids(with blocking: CreatorBlocking) -> Set<String> { ids.union(blocking.ids) }

    public mutating func hide(_ comic: Entry) {
        guard LibraryComic.isSlug(comic.id), !comic.title.isEmpty else { return }
        entries.removeAll { $0.id == comic.id }
        entries.insert(comic, at: 0)
    }

    public mutating func show(_ id: String) {
        entries.removeAll { $0.id == id }
    }
}

extension LibraryCatalog {
    /// The catalog as the shelves and Search show it. The store keeps the whole one: where its next page starts is
    /// counted in the catalog's own rows, and a comic shown again is back at once.
    public func without(_ hidden: Set<String>) -> LibraryCatalog {
        guard !hidden.isEmpty else { return self }
        return LibraryCatalog(originals: originals.filter { !hidden.contains($0.id) },
                              members: members.filter { !hidden.contains($0.id) },
                              series: series, nextOffset: nextOffset, refreshedAt: refreshedAt,
                              issues: issues.filter { !hidden.contains($0.id) })
    }
}

extension ReadingLog {
    /// Without the hidden comics' cards, Continue reading leaves them out. Their places stay, so a hidden comic opened
    /// from its link still says where the person stopped.
    public func without(_ hidden: Set<String>) -> ReadingLog {
        guard !hidden.isEmpty else { return self }
        return ReadingLog(places: places, cards: cards.filter { !hidden.contains($0.id) }, removed: removed)
    }
}

extension NextStory {
    /// The stories that may come after `slug`. The comic just read stays in the list even when it is hidden, because
    /// its place there says which one comes next.
    public static func candidates(_ catalog: [NextStoryCandidate], after slug: String,
                                  hidden: Set<String>) -> [NextStoryCandidate] {
        catalog.filter { $0.slug == slug || !hidden.contains($0.slug) }
    }
}
