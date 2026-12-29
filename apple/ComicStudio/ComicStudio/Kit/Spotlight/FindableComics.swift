import Foundation

/// A comic as the system may find it: what Spotlight shows, and what Siri and Shortcuts know it by. It says what the
/// app's own cards say and nothing more; of the person's own comics that is the title and the stage.
public struct FindableComic: Equatable, Identifiable, Sendable {
    /// Why the comic can be found, which is also what takes it away again. Spotlight groups the entries by it.
    public enum Shelf: String, CaseIterable, Codable, Sendable {
        case originals, read, own
    }

    /// The picture the app already shows for the comic. The system gets a copy only when the device has it.
    public enum Cover: Hashable, Sendable {
        /// A Studio Original's, which the app brings along; a newer one has only its published cover.
        case original(String, URL?)
        case published(URL)
        /// The private path of the cover in My comics.
        case own(String)
    }

    public let comic: FoundComic
    public let shelf: Shelf
    public let title: String
    public let detail: String
    /// More words that find it.
    public let keywords: [String]
    public let cover: Cover?

    public var id: String { comic.id }

    init(_ comic: LibraryComic, on shelf: Shelf) {
        self.comic = .published(comic.id)
        self.shelf = shelf
        title = comic.title
        detail = (comic.isOriginal ? "Studio Original · " : "") + comic.facts
        keywords = [comic.isOriginal ? "Studio Original" : nil, comic.creator, comic.style].compactMap { $0 }
        cover = comic.isOriginal ? .original(comic.id, comic.cover) : comic.cover.map(Cover.published)
    }

    init?(_ comic: MyComic) {
        guard let place = FoundComic(id: FoundComic.own(comic.id).id) else { return nil }
        self.comic = place
        shelf = .own
        title = comic.title
        if let set = comic.set {
            detail = set.word + " · " + set.progress
        } else {
            // Without a stage the card says "Open to see", which means nothing outside the app.
            detail = comic.stage == nil && !comic.isPublic ? "Your comic" : "Your comic · " + comic.word
        }
        keywords = []
        cover = comic.cover.map(Cover.own)
    }

    /// Changes when anything the system shows of the comic does. The same in every launch, unlike Swift's own hashes.
    var fingerprint: UInt64 {
        var parts = [shelf.rawValue, title, detail] + keywords
        switch cover {
        case nil: break
        case .original(let slug, let url): parts += ["original", slug, url?.absoluteString ?? ""]
        case .published(let url): parts += ["published", url.absoluteString]
        case .own(let path): parts += ["own", path]
        }
        return StableHash.of(parts)
    }
}

/// FNV-1a, 64 bits: small and the same in every launch. It tells texts apart; it does not protect them.
enum StableHash {
    static func of(_ parts: [String]) -> UInt64 {
        var hash: UInt64 = 0xcbf2_9ce4_8422_2325
        for part in parts {
            // A byte no text holds ends each part, so "ab", "c" and "a", "bc" differ.
            for byte in Array(part.utf8) + [0xff] {
                hash = (hash ^ UInt64(byte)) &* 0x100_0000_01b3
            }
        }
        return hash
    }
}

/// What the app has on this device, as the system may find it: the Studio Originals, the comics read here, and the
/// signed-in person's own. Hidden comics are left out before they get here.
public struct FindableComics: Equatable, Sendable {
    /// Each comic once, on one shelf: the person's own, then an Original, then a comic read here.
    public let all: [FindableComic]
    private let unfinished: [String]

    /// `readHere` is every slug this device keeps a place in or a finished record of. One is findable only while the app
    /// can vouch for it: it is in the loaded catalog, or on Continue reading, whose comics are confirmed each time the
    /// catalog is read. `own` is nil when nobody is signed in or their list is not on this device.
    public init(catalog: LibraryCatalog, reading: ReadingLog, readHere: Set<String>, own: [MyComic]?, now: Date) {
        let mine = MyComic.ordered(own ?? [])
        let originals = catalog.originals.filter { $0.isListable && $0.isOriginal }
        let continued = reading.unfinished(in: catalog, now: now).map(\.comic)
        // Their own published comic is one comic with one entry, which opens as My comics opens it.
        let taken = Set(mine.filter { $0.link != nil }.compactMap(\.slug) + originals.map(\.id))
        let readHere = readHere.union(reading.places.map(\.comic))
        let read = LibraryCatalog.unique(continued + catalog.comics.filter { readHere.contains($0.id) && $0.isListable })
            .filter { !taken.contains($0.id) }
        var seen = Set<String>()
        all = (mine.compactMap(FindableComic.init) + originals.map { FindableComic($0, on: .originals) }
            + read.map { FindableComic($0, on: .read) }).filter { seen.insert($0.id).inserted }
        unfinished = continued.map { FoundComic.published($0.id).id }
    }

    /// Those of `ids` that are still here, in that order.
    public func comics(for ids: [String]) -> [FindableComic] {
        let known = Dictionary(all.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return ids.compactMap { known[$0] }
    }

    /// The comics whose title holds every word of `name`, best first.
    public func named(_ name: String) -> [FindableComic] {
        LibrarySearch.titled(name, in: all, title: \.title)
    }

    /// What Siri knows by name and Shortcuts offers first: what the person is in the middle of, their own comics, what
    /// they read here, then the Originals.
    public func suggested(limit: Int = 40) -> [FindableComic] {
        let started = comics(for: unfinished)
        var seen = Set<String>()
        let rest = [FindableComic.Shelf.own, .read, .originals].flatMap { shelf in all.filter { $0.shelf == shelf } }
        return Array((started + rest).filter { seen.insert($0.id).inserted }.prefix(limit))
    }
}
