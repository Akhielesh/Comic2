import Foundation

/// The covers kept on the device: each file's size and when it was last shown, kept in the app's own index rather than
/// read from the file system. When the covers outgrow their limit, the ones not shown for longest go first.
public struct CoverCacheLedger: Codable, Equatable, Sendable {
    struct Entry: Codable, Equatable, Sendable {
        var bytes: Int
        var shownAt: Date
    }

    private(set) var entries: [String: Entry] = [:]

    public init() {}

    public var totalBytes: Int { entries.values.reduce(0) { $0 + $1.bytes } }
    public var names: Set<String> { Set(entries.keys) }

    public mutating func stored(_ name: String, bytes: Int, now: Date) {
        entries[name] = Entry(bytes: max(0, bytes), shownAt: now)
    }

    /// False when the ledger does not know the file.
    @discardableResult
    public mutating func shown(_ name: String, now: Date) -> Bool {
        guard entries[name] != nil else { return false }
        entries[name]?.shownAt = now
        return true
    }

    public mutating func removed(_ name: String) { entries[name] = nil }

    /// Takes the files to delete out of the ledger and names them. Clearing to four fifths of the limit keeps a full
    /// cache from deleting one file for every new one.
    public mutating func trim(toFit limit: Int) -> [String] {
        var total = totalBytes
        guard total > limit else { return [] }
        let target = limit / 5 * 4
        var gone: [String] = []
        for (name, entry) in entries.sorted(by: { ($0.value.shownAt, $0.key) < ($1.value.shownAt, $1.key) }) {
            guard total > target else { break }
            total -= entry.bytes
            entries[name] = nil
            gone.append(name)
        }
        return gone
    }

    /// The file a published cover is kept in, from its storage path; nil for any other address, which is never fetched
    /// or kept. A cover's path names one picture for good, so a kept file never goes stale.
    public static func fileName(for cover: URL) -> String? {
        let storage = ComicCatalogAPI.origin.absoluteString + "/storage/v1/object/public/comic-assets/"
        let address = cover.absoluteString
        guard address.hasPrefix(storage) else { return nil }
        let path = address.dropFirst(storage.count)
        guard !path.contains(".."), path.range(of: #"^pub/[A-Za-z0-9]{22}/[A-Za-z0-9._/-]{1,200}$"#,
                                               options: .regularExpression) != nil else { return nil }
        return path.dropFirst(4).replacingOccurrences(of: "/", with: "_")
    }

    /// The pixel size to decode a cover at, rounded up to a few sizes so one picture serves every cover near it.
    public static func pixels(for length: Double) -> Int {
        [240, 480, 720, 1_080, 1_600].first { Double($0) >= length } ?? 2_048
    }
}
