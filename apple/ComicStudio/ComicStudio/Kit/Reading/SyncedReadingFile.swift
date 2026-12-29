import Foundation

/// The copy of the account's places on this device, so that Continue reading has them at a cold start. It belongs to one
/// person: for anybody else, and for nobody, it is deleted instead of read.
public struct SyncedReadingFile: Sendable {
    private struct Kept: Codable {
        let person: String
        let reading: SyncedReading
        let readAt: Date?
    }

    private let folder: URL
    private var file: URL { folder.appendingPathComponent("places.json") }

    #if os(iOS)
    private static let writing: Data.WritingOptions = [.atomic, .completeFileProtectionUntilFirstUserAuthentication]
    #else
    private static let writing: Data.WritingOptions = [.atomic]
    #endif

    /// A folder of its own: `wipe` removes all of it.
    public init(folder: URL) {
        self.folder = folder
    }

    public func read(for person: String) -> ReadingSync {
        guard let data = try? Data(contentsOf: file) else { return ReadingSync() }
        guard let kept = try? JSONDecoder().decode(Kept.self, from: data), kept.person == person else {
            wipe()
            return ReadingSync()
        }
        return ReadingSync(reading: kept.reading, readAt: kept.readAt)
    }

    public func write(_ sync: ReadingSync, for person: String) {
        guard let reading = sync.reading,
              let data = try? JSONEncoder().encode(Kept(person: person, reading: reading, readAt: sync.readAt)) else { return }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try? data.write(to: file, options: Self.writing)
    }

    public func wipe() {
        try? FileManager.default.removeItem(at: folder)
    }
}
