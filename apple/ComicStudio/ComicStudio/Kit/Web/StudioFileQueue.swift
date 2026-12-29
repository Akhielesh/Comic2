import Foundation

/// The files the Studio's page has asked the app to hand over, in the order it asked. One share sheet at a time: each file
/// waits for the ones before it, however fast it was saved.
public struct StudioFileQueue: Sendable, Equatable {
    public enum Outcome: Sendable, Equatable {
        case saved
        case failed
    }

    /// Behind the one whose turn it is. A person asks for one or two; hundreds would be a page gone wrong.
    public static let mostWaiting = 5

    private struct File: Sendable, Equatable {
        let id: UUID
        /// Nil while it is still being saved.
        var outcome: Outcome?
    }

    private var files: [File] = []

    public init() {}

    /// False when enough are waiting already; the file is dropped.
    public mutating func add(_ id: UUID) -> Bool {
        guard files.count <= Self.mostWaiting else { return false }
        files.append(File(id: id))
        return true
    }

    public mutating func finish(_ id: UUID, _ outcome: Outcome) {
        guard let index = files.firstIndex(where: { $0.id == id }) else { return }
        files[index].outcome = outcome
    }

    /// The person has seen it, or has been told that it could not be saved.
    public mutating func remove(_ id: UUID) {
        files.removeAll { $0.id == id }
    }

    /// The file whose turn it is, once it is known what became of it.
    public var next: (id: UUID, outcome: Outcome)? {
        guard let first = files.first, let outcome = first.outcome else { return nil }
        return (first.id, outcome)
    }

    /// The person waits for a file that is still being saved.
    public var isPreparing: Bool {
        files.first.map { $0.outcome == nil } ?? false
    }
}

/// How long the app waits for a file from which nothing comes: a minute. Every later file waits behind it. Counted in
/// looks and not by a clock, which goes on while the app is suspended and the file stands still.
public struct StudioFilePatience: Sendable, Equatable {
    /// In seconds.
    public static let lookEvery = 5
    static let mostQuietLooks = 12

    private var bytes: Int64 = 0
    private var quietLooks = 0

    public init() {}

    /// Asked at each look, with how much of the file has come so far.
    public mutating func isOver(bytes: Int64) -> Bool {
        quietLooks = bytes == self.bytes ? quietLooks + 1 : 0
        self.bytes = bytes
        return quietLooks >= Self.mostQuietLooks
    }
}
