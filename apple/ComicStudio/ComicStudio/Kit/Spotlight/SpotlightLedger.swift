import Foundation

/// What this app has put into Spotlight, which cannot be asked. It always names at least what is there: an entry is
/// written down before it goes in and crossed out after it is gone, so an app that was closed half-way knows at the next
/// launch what may be left. It holds no titles.
struct SpotlightLedger: Codable, Equatable, Sendable {
    struct Entry: Codable, Equatable, Sendable {
        let shelf: FindableComic.Shelf
        /// What went in; nil while it is on its way.
        var fingerprint: UInt64?
        var hasCover = false
    }

    /// A new shape, or new words on every entry, takes a new number; Spotlight is then filled again.
    static let version = 1

    private(set) var version = Self.version
    /// Whose own comics are in it, as a mark that is not their id; nil when nobody is signed in.
    var owner: String?
    var entries: [String: Entry] = [:]

    init(owner: String?) {
        self.owner = owner
    }

    func holds(_ shelf: FindableComic.Shelf) -> Bool {
        entries.values.contains { $0.shelf == shelf }
    }

    mutating func cross(out shelves: [FindableComic.Shelf]) {
        entries = entries.filter { !shelves.contains($0.value.shelf) }
    }
}

/// Where the ledger is kept: in the caches folder, which no backup holds, so a restored device, whose Spotlight is empty,
/// starts again. Without a readable ledger Spotlight is emptied and filled anew.
public struct SpotlightLedgerFile: Sendable {
    private let file: URL
    private var request: URL { file.appendingPathExtension("again") }

    public init(folder: URL) {
        file = folder.appendingPathComponent("entries.json")
    }

    func read() -> SpotlightLedger? {
        guard let data = try? Data(contentsOf: file),
              let ledger = try? JSONDecoder().decode(SpotlightLedger.self, from: data),
              ledger.version == SpotlightLedger.version else { return nil }
        return ledger
    }

    func write(_ ledger: SpotlightLedger) throws {
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(ledger).write(to: file, options: .atomic)
    }

    /// Spotlight lost what it had. The request is a file of its own, so it outlasts the app being closed right after.
    public func askToStartAgain() {
        try? noteNewStart()
    }

    func noteNewStart() throws {
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data().write(to: request, options: .atomic)
    }

    var isAskedToStartAgain: Bool { FileManager.default.fileExists(atPath: request.path) }

    func startedAgain() {
        try? FileManager.default.removeItem(at: request)
    }
}
