import Foundation

/// An entry on its way into Spotlight.
public struct SpotlightEntry: Equatable, Sendable {
    public let comic: FindableComic
    /// A small copy of the cover, when this device has it.
    public let cover: Data?
}

/// Spotlight, or a stand-in for it in the tests. Every call returns once Spotlight has taken it.
public protocol SpotlightIndexing: Sendable {
    /// Adds the entries; one with a known id takes the old one's place.
    func put(_ entries: [SpotlightEntry]) async throws
    func remove(ids: [String]) async throws
    func remove(shelves: [FindableComic.Shelf]) async throws
    func removeEverything() async throws
}

/// Keeps Spotlight the same as what the app knows. Whatever has to leave goes before anything is added, and the ledger
/// makes good at the next launch what the app was closed in the middle of. Ask for one round at a time.
public actor SpotlightKeeper {
    public struct Wish: Sendable {
        let comics: [FindableComic]
        let owner: String?
        let knowsOwn: Bool

        /// `person` is the signed-in account's id, nil when there is none. `knowsOwn` is false while the list of their
        /// comics is not on this device yet; what Spotlight has of it stays until it is, for the same person only.
        public init(comics: [FindableComic], person: String?, knowsOwn: Bool) {
            self.comics = person == nil ? comics.filter { $0.shelf != .own } : comics
            owner = person.map { String(StableHash.of(["person", $0]), radix: 16) }
            self.knowsOwn = person == nil || knowsOwn
        }
    }

    private static let batch = 20
    /// Spotlight that keeps losing its entries is left alone until the next launch.
    private static let mostNewStarts = 3

    private let index: any SpotlightIndexing
    private let file: SpotlightLedgerFile
    private let cover: @Sendable (FindableComic) async -> Data?
    private var ledger: SpotlightLedger?
    private var hasTidied = false
    private var newStarts = 0

    /// `cover` gives a small copy of a cover that is on this device, and never asks the network.
    public init(index: any SpotlightIndexing, file: SpotlightLedgerFile,
                cover: @escaping @Sendable (FindableComic) async -> Data?) {
        self.index = index
        self.file = file
        self.cover = cover
    }

    /// False when Spotlight or the disk refused, or a newer wish cut in (the task was cancelled); the next round goes on
    /// from there.
    public func bring(_ wish: Wish) async -> Bool {
        do {
            var ledger = try await opened(for: wish)
            try await removeUnwanted(wish, &ledger)
            hasTidied = true
            return try await addMissing(wish, &ledger)
        } catch {
            // The ledger on the device says what may be in Spotlight; this copy may not.
            ledger = nil
            return false
        }
    }

    private func save(_ ledger: SpotlightLedger) throws {
        try file.write(ledger)
        self.ledger = ledger
    }

    private func opened(for wish: Wish) async throws -> SpotlightLedger {
        let isAsked = file.isAskedToStartAgain && newStarts < Self.mostNewStarts
        if !isAsked, let ledger = ledger ?? file.read() { return ledger }
        // Written down first: where the disk cannot be written yet, Spotlight stays as the ledger there says it is.
        if !isAsked { try file.noteNewStart() }
        try await index.removeEverything()
        let empty = SpotlightLedger(owner: wish.owner)
        try save(empty)
        if isAsked { newStarts += 1 }
        file.startedAgain()
        return empty
    }

    private func removeUnwanted(_ wish: Wish, _ ledger: inout SpotlightLedger) async throws {
        if ledger.owner != wish.owner {
            if ledger.owner != nil {
                try await index.remove(shelves: [.own])
                ledger.cross(out: [.own])
            }
            ledger.owner = wish.owner
            try save(ledger)
        }
        let known = FindableComic.Shelf.allCases.filter { $0 != .own || wish.knowsOwn }
        // By the shelf's name, which also takes what the ledger might not know. The first round of a launch does so for
        // every shelf that should be empty, whatever the ledger says.
        let emptied = known.filter { shelf in
            !wish.comics.contains { $0.shelf == shelf } && (!hasTidied || ledger.holds(shelf))
        }
        if !emptied.isEmpty {
            try await index.remove(shelves: emptied)
            ledger.cross(out: emptied)
            try save(ledger)
        }
        let wanted = Set(wish.comics.map(\.id))
        let gone = ledger.entries.filter { known.contains($0.value.shelf) && !wanted.contains($0.key) }.keys.sorted()
        if !gone.isEmpty {
            try await index.remove(ids: gone)
            for id in gone { ledger.entries[id] = nil }
            try save(ledger)
        }
    }

    /// New and changed entries, then those whose cover has reached the device since.
    private func addMissing(_ wish: Wish, _ ledger: inout SpotlightLedger) async throws -> Bool {
        let changed = wish.comics.filter { ledger.entries[$0.id]?.fingerprint != $0.fingerprint }
        let coverless = wish.comics.filter { comic in
            guard comic.cover != nil, let entry = ledger.entries[comic.id] else { return false }
            return entry.fingerprint == comic.fingerprint && !entry.hasCover
        }
        for start in stride(from: 0, to: changed.count, by: Self.batch) {
            var entries: [SpotlightEntry] = []
            for comic in changed[start..<min(start + Self.batch, changed.count)] {
                let cover = await cover(comic)
                // Covers take a moment. Whoever signed out meanwhile gets no new entry.
                guard !Task.isCancelled else { return false }
                entries.append(SpotlightEntry(comic: comic, cover: cover))
            }
            try await put(entries, &ledger)
        }
        for comic in coverless {
            let cover = await cover(comic)
            guard !Task.isCancelled else { return false }
            if let cover { try await put([SpotlightEntry(comic: comic, cover: cover)], &ledger) }
        }
        return !Task.isCancelled
    }

    private func put(_ entries: [SpotlightEntry], _ ledger: inout SpotlightLedger) async throws {
        for entry in entries {
            ledger.entries[entry.comic.id] = SpotlightLedger.Entry(shelf: entry.comic.shelf)
        }
        try save(ledger)
        try await index.put(entries)
        for entry in entries {
            ledger.entries[entry.comic.id] = SpotlightLedger.Entry(
                shelf: entry.comic.shelf, fingerprint: entry.comic.fingerprint, hasCover: entry.cover != nil
            )
        }
        try save(ledger)
    }
}
