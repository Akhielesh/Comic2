import Foundation

/// Where a comic was left on this device, per edition. Page numbers are the ones `?p=` uses: 0 is the cover.
public struct ReadingRecord: Codable, Equatable, Sendable {
    /// The edition read last.
    public private(set) var edition: String?
    public private(set) var pages: [String: Int]
    /// Read to the End card since the last page was opened.
    public private(set) var isFinished: Bool
    /// When this place was reached. Nil for one an earlier version kept.
    public private(set) var readAt: Date?

    public init() {
        edition = nil
        pages = [:]
        isFinished = false
        readAt = nil
    }

    /// Opening a comic where it was left, or in another edition, is not a newer place than the one it had.
    public mutating func read(page: Int, edition: String, now: Date = Date()) {
        if readAt == nil || isFinished || self.edition.flatMap({ pages[$0] }) != page { readAt = now }
        self.edition = edition
        pages[edition] = page
        isFinished = false
    }

    /// The last page is on screen beside this one.
    mutating func sawLastPage(now: Date) {
        readAt = now
    }

    public mutating func finish(now: Date = Date()) {
        if !isFinished || readAt == nil { readAt = now }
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

    /// Returns when the person reached that page: now, unless the comic was left on it.
    @discardableResult
    public func save(page: Int, edition: String, for slug: String, now: Date = Date()) -> Date {
        var record = record(for: slug) ?? ReadingRecord()
        record.read(page: page, edition: edition, now: now)
        write(record, for: slug)
        defaults.set(page, forKey: Self.pageKey(slug))
        return record.readAt ?? now
    }

    /// The last page is on screen beside an earlier one, whose number was kept. The record goes on opening the comic at
    /// that one; the plain number says how far the comic was read, so it leaves Continue reading. Returns when the last
    /// page was reached; nil when nothing is kept of it.
    @discardableResult
    public func sawLastPage(_ number: Int, of slug: String, now: Date = Date()) -> Date? {
        guard var record = record(for: slug), !record.isFinished else { return nil }
        if defaults.object(forKey: Self.pageKey(slug)) as? Int != number {
            defaults.set(number, forKey: Self.pageKey(slug))
            record.sawLastPage(now: now)
            write(record, for: slug)
        }
        return record.readAt
    }

    /// Returns when the comic was finished; nil when nothing is kept of it.
    @discardableResult
    public func finish(_ slug: String, now: Date = Date()) -> Date? {
        defaults.removeObject(forKey: Self.pageKey(slug))
        guard var record = record(for: slug) else { return nil }
        record.finish(now: now)
        write(record, for: slug)
        return record.readAt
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

/// The edition and page a comic opens at. What the link asks for wins, then the newer of this device's place and the
/// account's, then the publication. The account knows no edition, so this device's stays.
public struct ReadingStart: Equatable, Sendable {
    public let edition: String
    /// Nil opens where the publication starts.
    public let page: Int?
    /// The person has read the comic to its end, so opening it again does not start it again.
    public let isFinished: Bool

    public init(linkPage: Int?, linkEdition: String?, record: ReadingRecord?, earlierPage: Int?,
                account: SyncedPlace? = nil, editions: [String], defaultEdition: String) {
        let saved = record?.edition.flatMap { editions.contains($0) ? $0 : nil }
        edition = linkEdition ?? saved ?? defaultEdition
        if let account, account.isNewer(than: record) {
            isFinished = account.isAtTheEnd
            page = linkPage ?? (account.isAtTheEnd ? nil : account.page)
        } else {
            isFinished = record?.isFinished == true
            page = linkPage ?? record?.page(in: edition) ?? (record == nil ? earlierPage : nil)
        }
    }
}
