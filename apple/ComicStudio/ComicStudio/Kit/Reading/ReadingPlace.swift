import Foundation

/// Where a comic was left on this device, per edition. Page numbers are the ones `?p=` uses: 0 is the cover.
public struct ReadingRecord: Codable, Equatable, Sendable {
    /// The edition read last.
    public private(set) var edition: String?
    public private(set) var pages: [String: Int]
    /// Read to the End card since the last page was opened.
    public private(set) var isFinished: Bool

    public init() {
        edition = nil
        pages = [:]
        isFinished = false
    }

    public mutating func read(page: Int, edition: String) {
        self.edition = edition
        pages[edition] = page
        isFinished = false
    }

    public mutating func finish() {
        isFinished = true
    }

    /// The page to open `edition` at: its own place, else the place in the edition read last. A finished comic opens
    /// from its beginning.
    public func page(in edition: String) -> Int? {
        guard !isFinished else { return nil }
        return pages[edition] ?? self.edition.flatMap { pages[$0] }
    }
}

/// Reading records in the app's defaults. The last page also stays under the key earlier builds used, as a plain
/// number: they keep their place in both directions, and Continue reading looks at it. A finished comic has none.
public struct ReadingPlaceStore {
    private let defaults: UserDefaults

    public init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    public static func pageKey(_ slug: String) -> String { "ComicStudio.publication.page." + slug }
    public static func recordKey(_ slug: String) -> String { "ComicStudio.publication.record." + slug }

    public func record(for slug: String) -> ReadingRecord? {
        defaults.data(forKey: Self.recordKey(slug)).flatMap { try? JSONDecoder().decode(ReadingRecord.self, from: $0) }
    }

    /// The page an earlier build kept, when there is no record yet.
    public func earlierPage(for slug: String) -> Int? {
        record(for: slug) == nil ? defaults.object(forKey: Self.pageKey(slug)) as? Int : nil
    }

    public func save(page: Int, edition: String, for slug: String) {
        var record = record(for: slug) ?? ReadingRecord()
        record.read(page: page, edition: edition)
        write(record, for: slug)
        defaults.set(page, forKey: Self.pageKey(slug))
    }

    /// The last page is on screen beside an earlier one, whose number was kept. The record goes on opening the comic at
    /// that one; the plain number says how far the comic was read, so it leaves Continue reading.
    public func sawLastPage(_ number: Int, of slug: String) {
        guard let record = record(for: slug), !record.isFinished else { return }
        defaults.set(number, forKey: Self.pageKey(slug))
    }

    public func finish(_ slug: String) {
        defaults.removeObject(forKey: Self.pageKey(slug))
        guard var record = record(for: slug) else { return }
        record.finish()
        write(record, for: slug)
    }

    /// A withdrawn, held or unlisted comic leaves nothing behind.
    public func forget(_ slug: String) {
        defaults.removeObject(forKey: Self.pageKey(slug))
        defaults.removeObject(forKey: Self.recordKey(slug))
    }

    private func write(_ record: ReadingRecord, for slug: String) {
        if let data = try? JSONEncoder().encode(record) { defaults.set(data, forKey: Self.recordKey(slug)) }
    }
}

/// The edition and page a comic opens at. What the link asks for wins, then the saved place, then the publication.
public struct ReadingStart: Equatable, Sendable {
    public let edition: String
    /// Nil opens where the publication starts.
    public let page: Int?

    public init(linkPage: Int?, linkEdition: String?, record: ReadingRecord?, earlierPage: Int?, editions: [String],
                defaultEdition: String) {
        let saved = record?.edition.flatMap { editions.contains($0) ? $0 : nil }
        edition = linkEdition ?? saved ?? defaultEdition
        page = linkPage ?? record?.page(in: edition) ?? (record == nil ? earlierPage : nil)
    }
}
