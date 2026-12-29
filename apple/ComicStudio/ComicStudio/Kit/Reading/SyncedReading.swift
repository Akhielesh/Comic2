import Foundation

/// A person's place in a public comic, as their account keeps it for their other devices. It names no edition.
public struct SyncedPlace: Codable, Equatable, Sendable {
    public let comic: String
    /// From 1; the cover is not a place there.
    public let page: Int
    public let lastPage: Int
    /// When the person reached that page: by this device's clock for a page read here, otherwise by the server's.
    public let readAt: Date
    /// Goes up with every change in the account, so that nothing saved from another device is written over unseen.
    public let revision: Int

    /// Nil for anything the account could not have saved.
    public init?(comic: String, page: Int, lastPage: Int, readAt: Date, revision: Int) {
        guard LibraryComic.isSlug(comic), Self.isPage(page, of: lastPage), revision > 0 else { return nil }
        self.comic = comic
        self.page = page
        self.lastPage = lastPage
        self.readAt = readAt
        self.revision = revision
    }

    public init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        guard let place = Self(comic: try values.decode(String.self, forKey: .comic),
                               page: try values.decode(Int.self, forKey: .page),
                               lastPage: try values.decode(Int.self, forKey: .lastPage),
                               readAt: try values.decode(Date.self, forKey: .readAt),
                               revision: try values.decode(Int.self, forKey: .revision)) else {
            throw DecodingError.dataCorruptedError(forKey: .page, in: values, debugDescription: "Not a place.")
        }
        self = place
    }

    func read(at date: Date) -> SyncedPlace {
        SyncedPlace(comic: comic, page: page, lastPage: lastPage, readAt: date, revision: revision) ?? self
    }

    static func isPage(_ page: Int, of lastPage: Int) -> Bool {
        page >= 1 && page <= lastPage && lastPage <= 500
    }

    /// Everywhere, a comic read to its end is one left on its last page: it is never one to continue.
    public var isAtTheEnd: Bool { page >= lastPage }

    /// Whether the account knows better where the person is than this device does. The same moment is the page this
    /// device sent itself or has opened at, and a comic that was only opened here has no time to compare.
    public func isNewer(than record: ReadingRecord?) -> Bool {
        guard let own = record?.readAt else { return true }
        return readAt > own
    }
}

/// What the account says about syncing the reading places: whether it is on, and the places.
public struct SyncedReading: Codable, Equatable, Sendable {
    public let isOn: Bool
    /// The consent the places are saved under. Clearing or turning off, on any device, ends it and starts another.
    public let epoch: String?
    /// The one read last comes first.
    public private(set) var places: [SyncedPlace]

    public init(isOn: Bool, epoch: String?, places: [SyncedPlace]) {
        self.isOn = isOn
        self.epoch = epoch
        self.places = places
    }

    /// The server's answer, checked as the web checks it: a place that is not one is dropped, and an answer that is not
    /// one throws.
    public init(answer data: Data) throws {
        let answer = try JSONDecoder().decode(Answer.self, from: data)
        isOn = answer.enabled
        epoch = answer.epoch
        var seen = Set<String>()
        places = answer.enabled ? answer.reads.prefix(ReadingLog.shownLimit).compactMap(\.place)
            .filter { seen.insert($0.comic).inserted } : []
    }

    private struct Answer: Decodable {
        let enabled: Bool
        let epoch: String?
        let reads: [Row]

        private enum Key: String, CodingKey { case enabled, epoch, reads }

        init(from decoder: Decoder) throws {
            let values = try decoder.container(keyedBy: Key.self)
            enabled = try values.decode(Bool.self, forKey: .enabled)
            // Only somebody who has never turned it on has none, and the answer says so.
            epoch = try values.decodeNil(forKey: .epoch) ? nil : values.decode(String.self, forKey: .epoch)
            guard epoch?.isEmpty != true, epoch != nil || !enabled else {
                throw DecodingError.dataCorruptedError(forKey: .epoch, in: values, debugDescription: "No consent.")
            }
            reads = try values.decode([Row].self, forKey: .reads)
        }
    }

    private struct Row: Decodable {
        let place: SyncedPlace?

        private struct Fields: Decodable {
            let slug: String
            let page, lastPage, revision: Int
            /// Milliseconds since 1970.
            let at: Int
        }

        init(from decoder: Decoder) {
            // The most a web page can count to exactly.
            let most = 9_007_199_254_740_991
            guard let row = try? Fields(from: decoder), row.at > 0, row.at <= most, row.revision <= most else {
                place = nil
                return
            }
            place = SyncedPlace(comic: row.slug, page: row.page, lastPage: row.lastPage,
                                readAt: Date(timeIntervalSince1970: Double(row.at) / 1_000), revision: row.revision)
        }
    }

    public func place(in comic: String) -> SyncedPlace? {
        places.first { $0.comic == comic }
    }

    /// Those that still count: the account forgets a place after 30 days, and so does the copy kept here.
    public func places(now: Date) -> [SyncedPlace] {
        isOn ? places.filter { now.timeIntervalSince($0.readAt) < ReadingLog.shownFor } : []
    }

    /// The answer read at `now`, after `earlier`, with times that can be compared with this device's own: the server's
    /// clock may differ from this one.
    /// - A page known already, such as one this device saved, keeps its time.
    /// - Nothing was read later than now, or no page read here from now on could be the newer one.
    /// - A higher revision was saved after the one known here, whatever the clocks say.
    func withTimes(after earlier: SyncedReading?, now: Date) -> SyncedReading {
        var next = self
        next.places = places.map { place in
            let known = earlier?.epoch == epoch ? earlier?.place(in: place.comic) : nil
            guard let known else { return place.read(at: min(place.readAt, now)) }
            if place.revision == known.revision, place.page == known.page {
                return place.read(at: min(known.readAt, now))
            }
            let after = place.revision > known.revision ? known.readAt.addingTimeInterval(0.001) : .distantPast
            return place.read(at: max(min(place.readAt, now), after))
        }
        return next
    }

    /// The account took this page.
    mutating func keep(_ place: SyncedPlace) {
        places.removeAll { $0.comic == place.comic }
        places.insert(place, at: 0)
        if places.count > ReadingLog.shownLimit { places.removeLast(places.count - ReadingLog.shownLimit) }
    }

    mutating func forget(_ comic: String) {
        places.removeAll { $0.comic == comic }
    }
}

extension ReadingPlaceStore {
    /// Whether the person read the comic to its end, here or on another device, and has not started it again since.
    public func isFinished(_ slug: String, account: SyncedPlace?) -> Bool {
        let record = record(for: slug)
        if let account, account.isNewer(than: record) { return account.isAtTheEnd }
        return record?.isRead == true
    }
}

extension ReadingLog {
    /// The places of this device and of the person's account together, for everything that shows where they are: the
    /// newer of the two for each comic. Nothing of the account's is ever put into the log itself. `record` is what the
    /// reader keeps of a comic here; it also remembers a finished one, which has no place any more, and says of the
    /// others whether their end was reached.
    public func with(_ account: [SyncedPlace], record: (String) -> ReadingRecord?) -> ReadingLog {
        var places = self.places
        for index in places.indices { places[index].endReached = record(places[index].comic)?.endReached }
        for place in account where place.isNewer(than: record(place.comic)) {
            var readAt = place.readAt
            if let own = places.firstIndex(where: { $0.comic == place.comic }) {
                // Opened here meanwhile: it still comes first.
                readAt = max(readAt, places.remove(at: own).readAt)
            }
            places.append(Place(comic: place.comic, page: place.page, readAt: readAt, lastPage: place.lastPage))
        }
        return ReadingLog(places: account.isEmpty ? places : Self.newestFirst(places), cards: cards, removed: removed)
    }

    /// The comics read to their end, here or on another device, and not started again since. The newer place decides,
    /// as everywhere: the account's by its own last page, this device's by what the reader wrote down. `comic` is only
    /// asked for a place from before the reader did. This is the log `with(_:record:)` gives, and `records` all there
    /// are.
    public func read(account: [SyncedPlace], records: [String: ReadingRecord],
                     comic: (String) -> LibraryComic?) -> Set<String> {
        var read = Set(records.filter { $0.value.isRead }.keys)
        for place in places where records[place.comic]?.endReached == nil && !read.contains(place.comic) {
            if let card = comic(place.comic), place.isAtTheEnd(of: card) { read.insert(place.comic) }
        }
        for place in account where place.isNewer(than: records[place.comic]) {
            if place.isAtTheEnd { read.insert(place.comic) } else { read.remove(place.comic) }
        }
        return read
    }
}
