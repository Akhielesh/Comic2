import ComicKit
import XCTest

final class DailyOriginalTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private let originals = StudioOriginals.firstLaunch
    private let west = "DSOriginalWest001"
    private let bird = "DSOriginalBird001"

    private func reading(_ comics: [LibraryComic], page: Int = 4) -> ReadingLog {
        var log = ReadingLog()
        log.note(Dictionary(uniqueKeysWithValues: comics.map { ($0.id, page) }), now: now)
        return log
    }

    private func featured(_ comics: [LibraryComic], reading log: ReadingLog = ReadingLog(), finished: Set<String> = [],
                          day: Int, keeping current: String? = nil) -> String? {
        LibraryShelves.featured(in: LibraryCatalog(originals: comics), reading: log, finished: finished, filter: .all,
                                day: day, keeping: current, now: now)?.id
    }

    func testEachDayHasAnotherOriginalAndTheFirstIsWest() {
        let days = (0..<9).map { featured(originals, day: $0) }
        XCTAssertEqual(days, originals.map(\.id), "Nine days, nine Originals.")
        XCTAssertEqual(days.first, west)
        XCTAssertEqual(featured(originals, day: 9), west)
        XCTAssertNotNil(featured(originals, day: -3), "A clock set back still shows one.")
    }

    func testWhatIsBeingReadIsNotFeatured() {
        XCTAssertEqual(featured(originals, reading: reading([originals[0]]), day: 0), bird)
        XCTAssertNil(featured(originals, reading: reading(originals), day: 0), "Continue reading has them all.")
        let long = ReadingLog(places: [.init(comic: west, page: 4, readAt: now.addingTimeInterval(-ReadingLog.shownFor))])
        XCTAssertEqual(featured(originals, reading: long, day: 0), west, "Continue reading no longer shows it.")
    }

    func testAFinishedOriginalComesBackOnlyWhenAllAreFinished() {
        XCTAssertEqual(featured(originals, finished: [west], day: 0), bird)
        XCTAssertEqual(featured(originals, reading: reading([originals[0]], page: 20), day: 0), bird,
                       "Its last page was on screen.")
        XCTAssertEqual(featured(originals, finished: Set(originals.map(\.id)), day: 0), west)
        XCTAssertEqual(featured(originals, reading: reading([originals[0]]), finished: Set(originals.map(\.id)), day: 0),
                       bird)
    }

    func testTheFilterAndTheNewestComicStandIn() {
        let teen = LibrarySamples.comic(1, rating: "PG-13", isOriginal: true)
        let kids = LibrarySamples.comic(2, rating: "PG", isOriginal: true)
        let cover = URL(string: "https://example.com/cover.webp")
        let members = (3...5).map { number in
            LibraryComic(id: LibrarySamples.slug(number), link: LibrarySamples.comic(number).link, title: "A Quiet Tide",
                         rating: "PG", pages: 12, cover: number == 3 ? nil : cover)
        }
        func featured(_ catalog: LibraryCatalog, _ log: ReadingLog = ReadingLog()) -> String? {
            LibraryShelves.featured(in: catalog, reading: log, finished: [], filter: .kidsFriendly, day: 0, now: now)?.id
        }
        XCTAssertEqual(featured(LibraryCatalog(originals: [teen, kids], members: members)), kids.id)
        XCTAssertEqual(featured(LibraryCatalog(members: members)), members[1].id, "The newest with a cover.")
        XCTAssertEqual(featured(LibraryCatalog(members: members), reading([members[1]])), members[2].id)
    }

    func testTodaysStaysUntilItIsBeingRead() {
        let catalog = LibraryCatalog(originals: originals)
        var daily = DailyOriginal(today: 700)
        func choose(_ log: ReadingLog = ReadingLog(), finished: Set<String> = [], today: Int) -> String? {
            daily.choose(in: catalog, reading: log, finished: finished, filter: .all, today: today, now: now)
            return daily.comic
        }
        XCTAssertEqual(choose(today: 700), west)
        XCTAssertEqual(choose(today: 701), bird)
        // Without what it kept, one Original fewer would mean another choice.
        XCTAssertEqual(choose(reading([originals[0]]), today: 701), bird)
        let next = choose(reading([originals[1]]), today: 701)
        XCTAssertEqual(next, originals[2].id)
        XCTAssertEqual(choose(finished: [west], today: 701), next, "The person came back from another comic.")
        XCTAssertEqual(choose(reading(originals), today: 701), nil)
        XCTAssertEqual(choose(today: 703), originals[3].id)
    }

    func testItIsKeptOverLaunches() throws {
        var daily = DailyOriginal(today: 700)
        daily.choose(in: LibraryCatalog(originals: originals), reading: ReadingLog(), finished: [], filter: .all, today: 702,
                     now: now)
        let kept = try JSONDecoder().decode(DailyOriginal.self, from: JSONEncoder().encode(daily))
        XCTAssertEqual(kept, daily)
        XCTAssertEqual(kept.number, 2)
        XCTAssertEqual(kept.comic, originals[2].id)
    }

    func testADayBeginsAtMidnightWhereThePersonIs() throws {
        let tokyo = try XCTUnwrap(TimeZone(identifier: "Asia/Tokyo"))
        let lisbon = try XCTUnwrap(TimeZone(identifier: "Europe/Lisbon"))
        // 2027-01-15, 08:00 in London and Lisbon, 17:00 in Tokyo.
        let morning = now
        XCTAssertEqual(DailyOriginal.day(of: morning, in: tokyo), DailyOriginal.day(of: morning, in: lisbon))
        let evening = morning.addingTimeInterval(8 * 3_600)
        XCTAssertEqual(DailyOriginal.day(of: evening, in: tokyo), DailyOriginal.day(of: morning, in: tokyo) + 1)
        XCTAssertEqual(DailyOriginal.day(of: evening, in: lisbon), DailyOriginal.day(of: morning, in: lisbon))
        // Lisbon’s day of 23 hours is one day like any other.
        let march = try XCTUnwrap(DateComponents(calendar: Calendar(identifier: .gregorian), timeZone: lisbon, year: 2027,
                                                 month: 3, day: 28, hour: 23, minute: 59).date)
        XCTAssertEqual(DailyOriginal.day(of: march, in: lisbon) + 1,
                       DailyOriginal.day(of: march.addingTimeInterval(120), in: lisbon))
        XCTAssertEqual(DailyOriginal.day(of: march, in: lisbon),
                       DailyOriginal.day(of: march.addingTimeInterval(-22 * 3_600), in: lisbon))
        XCTAssertEqual(DailyOriginal.day(of: morning.addingTimeInterval(365 * 86_400), in: lisbon),
                       DailyOriginal.day(of: morning, in: lisbon) + 365)
    }
}
