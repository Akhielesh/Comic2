import Foundation

/// Where a comic was left on this device, per edition. Page numbers are the ones `?p=` uses: 0 is the cover.
public struct ReadingRecord: Codable, Equatable, Sendable {
    /// The edition read last.
    public private(set) var edition: String?
    public private(set) var pages: [String: Int]
    /// Read to the End card since the last page was opened.
    public private(set) var isFinished: Bool
    /// When the person reached this place. Nil when no page has been turned to yet, and for one an earlier version kept:
    /// any place from the account is then the newer.
    public private(set) var readAt: Date?

    public init() {
        edition = nil
        pages = [:]
        isFinished = false
        readAt = nil
    }

    /// The page in the edition read last.
    var place: Int? { edition.flatMap { pages[$0] } }

    /// The person is on this page. The same page, also in another edition, is not a newer place than the one it was;
    /// returns whether this is one.
    @discardableResult
    public mutating func read(page: Int, edition: String, now: Date = Date()) -> Bool {
        let isNew = isFinished || place != page
        if isNew { readAt = now }
        self.edition = edition
        pages[edition] = page
        isFinished = false
        return isNew
    }

    /// The comic opened there, at a place reached at `readAt`.
    mutating func open(page: Int, edition: String, readAt: Date?) {
        read(page: page, edition: edition)
        self.readAt = readAt
    }

    /// The page stays, and only its time is another: the last page is on screen beside it, or the time was not known.
    mutating func wasReached(at date: Date) {
        readAt = date
    }

    public mutating func finish(now: Date = Date()) {
        if !isFinished { readAt = now }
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
    private static let timesKey = "ComicStudio.publication.keepsTimes"

    public func record(for slug: String) -> ReadingRecord? {
        defaults.data(forKey: Self.recordKey(slug)).flatMap { try? JSONDecoder().decode(ReadingRecord.self, from: $0) }
    }

    /// The page an earlier build kept, when there is no record yet.
    public func earlierPage(for slug: String) -> Int? {
        record(for: slug) == nil ? defaults.object(forKey: Self.pageKey(slug)) as? Int : nil
    }

    /// The comic opened at `page`, and nobody has turned one yet: the place keeps the time it had. Left on that page, with
    /// the last one beside it, it stays read that far.
    public func open(_ start: ReadingStart, at page: Int, for slug: String) {
        var record = record(for: slug) ?? ReadingRecord()
        let isWhereItWas = !record.isFinished && record.place == page && record.readAt == start.readAt
        record.open(page: page, edition: start.edition, readAt: start.readAt)
        write(record, for: slug)
        if !isWhereItWas { defaults.set(page, forKey: Self.pageKey(slug)) }
    }

    /// The person turned to `page`. Returns when, or nil if the comic was on it already: that is no newer place, and
    /// nothing to tell the account.
    @discardableResult
    public func save(page: Int, edition: String, for slug: String, now: Date = Date()) -> Date? {
        var record = record(for: slug) ?? ReadingRecord()
        let isNew = record.read(page: page, edition: edition, now: now)
        write(record, for: slug)
        guard isNew else { return nil }
        defaults.set(page, forKey: Self.pageKey(slug))
        return now
    }

    /// The last page is on screen beside an earlier one, whose number was kept. The record goes on opening the comic at
    /// that one; the plain number says how far the comic was read, so it leaves Continue reading. Returns when the last
    /// page was reached, or nil if that is not new or nothing is kept of the comic.
    @discardableResult
    public func sawLastPage(_ number: Int, of slug: String, now: Date = Date()) -> Date? {
        guard var record = record(for: slug), !record.isFinished,
              defaults.object(forKey: Self.pageKey(slug)) as? Int != number else { return nil }
        defaults.set(number, forKey: Self.pageKey(slug))
        record.wasReached(at: now)
        write(record, for: slug)
        return now
    }

    /// Returns when the comic was finished; nil if that is not new or nothing is kept of it.
    @discardableResult
    public func finish(_ slug: String, now: Date = Date()) -> Date? {
        defaults.removeObject(forKey: Self.pageKey(slug))
        guard var record = record(for: slug), !record.isFinished else { return nil }
        record.finish(now: now)
        write(record, for: slug)
        return now
    }

    /// All that is kept of a comic, as it is before a turn that may be taken back.
    public struct Kept: Equatable, Sendable {
        fileprivate let record: ReadingRecord?
        fileprivate let page: Int?
    }

    public func kept(of slug: String) -> Kept {
        Kept(record: record(for: slug), page: defaults.object(forKey: Self.pageKey(slug)) as? Int)
    }

    /// The turn since then was none: the place, its time and a finished comic are again what they were.
    public func putBack(_ kept: Kept, of slug: String) {
        forget(slug)
        if let record = kept.record { write(record, for: slug) }
        if let page = kept.page { defaults.set(page, forKey: Self.pageKey(slug)) }
    }

    /// Once, after the update from a version that kept no times: the Library's log knows when each of its places last
    /// changed. Without this the account's place would win over a page read here since.
    public func takeTimes(from log: ReadingLog) {
        guard !defaults.bool(forKey: Self.timesKey) else { return }
        defaults.set(true, forKey: Self.timesKey)
        for place in log.places where defaults.object(forKey: Self.pageKey(place.comic)) as? Int == place.page {
            guard var record = record(for: place.comic), record.readAt == nil else { continue }
            record.wasReached(at: place.readAt)
            write(record, for: place.comic)
        }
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
    /// When the person reached that place. Opening a comic is no turn of a page: only a page the link names is where they
    /// are now. Nil when there was no place, or nobody knows.
    public let readAt: Date?

    public init(linkPage: Int?, linkEdition: String?, record: ReadingRecord?, earlierPage: Int?,
                account: SyncedPlace? = nil, editions: [String], defaultEdition: String, now: Date = Date()) {
        let saved = record?.edition.flatMap { editions.contains($0) ? $0 : nil }
        edition = linkEdition ?? saved ?? defaultEdition
        if let account, account.isNewer(than: record) {
            isFinished = account.isAtTheEnd
            page = linkPage ?? (account.isAtTheEnd ? nil : account.page)
            readAt = linkPage == nil ? account.readAt : now
        } else {
            isFinished = record?.isFinished == true
            page = linkPage ?? record?.page(in: edition) ?? (record == nil ? earlierPage : nil)
            readAt = linkPage == nil ? record?.readAt : now
        }
    }
}
