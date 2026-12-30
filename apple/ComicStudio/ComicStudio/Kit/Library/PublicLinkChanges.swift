import Foundation

/// What two lists of one person's comics say about their public links: whether the public catalog can have changed, and
/// which comics are to be looked for in it or left out at once. Whether the catalog lists a comic, only the catalog knows.
public struct PublicLinkChanges: Equatable, Sendable {
    /// The new links of comics, in the order of the list.
    public let new: [String]
    /// The links that were public and are not any more.
    public let gone: Set<String>
    /// Whether any link is another one now. That of a series counts too, though nobody looks for a series by its address.
    public let areAny: Bool

    /// What is remembered between two reads: whose list it was, and the links that were public in it.
    public struct Memory: Equatable, Sendable {
        private var person: String?
        private var links: Set<String>?
        /// The comics that were public in a copy that does not say under which name, as an earlier version kept it.
        private var unnamed: Set<String> = []

        public init() {}

        /// A person's list is there again. `kept` is the copy this device has of it, if any.
        public mutating func open(for person: String, kept: [MyComic]?) {
            self.person = person
            links = kept.map(Self.links)
            unnamed = Set((kept ?? []).filter { $0.isPublic && $0.slug == nil }.map(\.id))
        }

        /// `list` was read for `person`; nil when the read failed, which says nothing and is not remembered. A first list
        /// has none before it to be compared with, and somebody else's is never compared. What was compared is
        /// remembered, so a comic that is public and not in the catalog is one change, not one at every read.
        public mutating func read(_ list: [MyComic]?, of person: String) -> PublicLinkChanges {
            guard let list else { return PublicLinkChanges(new: [], gone: [], areAny: false) }
            if self.person != person { open(for: person, kept: nil) }
            let now = Self.links(of: list)
            defer {
                links = now
                unnamed = []
            }
            guard var before = links else { return PublicLinkChanges(new: [], gone: [], areAny: false) }
            // The name is new to this device only.
            before.formUnion(Self.names(of: list.filter { unnamed.contains($0.id) }))
            let new = list.filter { $0.link != nil }.compactMap(\.slug).filter { !before.contains($0) }
            return PublicLinkChanges(new: new, gone: before.subtracting(now), areAny: before != now)
        }

        private static func links(of list: [MyComic]) -> Set<String> {
            names(of: list.filter(\.isPublic))
        }

        private static func names(of list: [MyComic]) -> Set<String> {
            Set(list.compactMap(\.slug).filter(LibraryComic.isSlug))
        }
    }
}
