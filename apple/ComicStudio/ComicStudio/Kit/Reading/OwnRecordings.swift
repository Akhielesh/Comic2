import Foundation

/// A reading aloud of the person's own comic that they started, for its recordings.
public struct OwnListening: Equatable, Sendable {
    public let edition: String
    /// The recordings still to be heard, the line under way first.
    public let files: [OwnComicFile]
    public let isMetered: Bool

    public init(edition: String, files: [OwnComicFile], isMetered: Bool) {
        self.edition = edition
        self.files = files
        self.isMetered = isMetered
    }
}

/// The recordings held in memory, and which one to fetch next. Without a metered connection the whole edition is fetched
/// while it lasts in the server's links, so that a reading behind a locked screen rarely needs new ones; with one, the
/// next twenty lines.
public struct OwnRecordingShelf: Sendable {
    public static let room = 64 * 1024 * 1024
    static let linesAhead = 20

    private var held: [OwnComicFile: Data] = [:]
    /// The one that came longest ago first.
    private var order: [OwnComicFile] = []
    private(set) var bytes = 0

    public init() {}

    public func recording(_ file: OwnComicFile) -> Data? { held[file] }

    /// Lets go of what came longest ago, of what was heard first of all. Says whether everything still to be heard stays.
    @discardableResult
    public mutating func keep(_ recording: Data, as file: OwnComicFile, for listening: OwnListening?) -> Bool {
        drop(file)
        held[file] = recording
        order.append(file)
        bytes += recording.count
        guard bytes > Self.room else { return true }
        let files = listening?.files ?? []
        let ahead = Set(files)
        for old in order where bytes > Self.room && !ahead.contains(old) { drop(old) }
        guard bytes > Self.room else { return true }
        for last in files.reversed() where bytes > Self.room { drop(last) }
        return false
    }

    public mutating func keepOnly(_ files: some Sequence<OwnComicFile>) {
        let files = Set(files)
        for old in order where !files.contains(old) { drop(old) }
    }

    /// Whether it is time to fetch again: a few at a time, so that new links serve many lines.
    func runsLow(for listening: OwnListening, isShort: Bool) -> Bool {
        listening.isMetered || isShort
            ? listening.files.prefix(Self.linesAhead / 2).contains { held[$0] == nil }
            : bytes(ahead: listening) < Self.room / 2
    }

    /// The next recording to fetch; nil when there is enough.
    func next(for listening: OwnListening, isShort: Bool, except others: (OwnComicFile) -> Bool) -> OwnComicFile? {
        let files = listening.isMetered || isShort ? listening.files.prefix(Self.linesAhead) : listening.files[...]
        guard bytes(ahead: listening) < Self.room else { return nil }
        return files.first { held[$0] == nil && !others($0) }
    }

    private func bytes(ahead listening: OwnListening) -> Int {
        Set(listening.files).reduce(0) { $0 + (held[$1]?.count ?? 0) }
    }

    private mutating func drop(_ file: OwnComicFile) {
        guard let recording = held.removeValue(forKey: file) else { return }
        bytes -= recording.count
        order.removeAll { $0 == file }
    }
}
