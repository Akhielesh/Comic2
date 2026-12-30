import Foundation

/// Which Studio Original the Library opens with today: another one each day, starting with the first of them on the
/// first day this device asked. Today's stays, also over launches, until the person starts reading it. Kept on the
/// device; no server is asked.
public struct DailyOriginal: Codable, Equatable, Sendable {
    private let firstDay: Int
    private var day: Int
    /// Today's, once one has been chosen.
    public private(set) var comic: String?

    public init(today: Int) {
        firstDay = today
        day = today
        comic = nil
    }

    /// How many days after the first one this is.
    public var number: Int { day - firstDay }

    /// Chooses today's from `catalog`. Yesterday's goes; today's stays while `LibraryShelves.featured` allows it.
    public mutating func choose(in catalog: LibraryCatalog, reading: ReadingLog, finished: Set<String>,
                                filter: LibraryFilter, today: Int, now: Date) {
        if today != day {
            day = today
            comic = nil
        }
        let chosen = LibraryShelves.featured(in: catalog, reading: reading, finished: finished, filter: filter,
                                             day: number, keeping: comic, now: now)
        // Without an Original the Library opens with the newest comic, which is not this rotation's to keep.
        comic = chosen.flatMap { $0.isOriginal ? $0.id : nil }
    }

    /// The day where the person is, counted so that the next one is one more, from midnight to midnight there.
    public static func day(of date: Date, in zone: TimeZone = .current) -> Int {
        let local = date.timeIntervalSinceReferenceDate + Double(zone.secondsFromGMT(for: date))
        return Int((local / 86_400).rounded(.down))
    }
}
