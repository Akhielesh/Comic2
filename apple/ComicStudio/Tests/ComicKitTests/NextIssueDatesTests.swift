import ComicKit
import XCTest

/// Continue reading's offer of the next issue, by the day that issue came out.
final class NextIssueDatesTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private func days(_ count: Double) -> Date { now.addingTimeInterval(-count * 86_400) }

    /// Night Market with issues 1 to 3, each out so many days ago where that is known, and another comic.
    private func catalog(out: [Int: Double] = [:], ratings: [Int: String] = [:], missing: Set<Int> = []) -> LibraryCatalog {
        LibraryCatalog(members: [LibrarySamples.comic(9)], series: [
            LibrarySeries(id: LibrarySamples.slug(50), title: "Night Market", isCollection: false,
                          issues: (1...3).map { .init(comic: LibrarySamples.slug($0), number: $0) })
        ], issues: (1...3).filter { !missing.contains($0) }.map {
            LibrarySamples.comic($0, "Part \($0)", rating: ratings[$0] ?? "PG", cameOut: out[$0].map(days))
        })
    }

    /// The captions on Continue reading, where issues were finished so many days ago.
    private func going(_ catalog: LibraryCatalog, _ log: ReadingLog = ReadingLog(), finished: [Int: Double],
                       filter: LibraryFilter = .all) -> [String?] {
        let times = Dictionary(uniqueKeysWithValues: finished.map { (LibrarySamples.slug($0), days($1)) })
        return LibraryShelves.shelf(.continueReading, in: catalog, reading: log, finishedAt: times, filter: filter,
                                    now: now)?.items.map(\.caption) ?? []
    }

    private func begun(_ pages: [Int: Int], daysAgo: Double) -> ReadingLog {
        var log = ReadingLog()
        log.note(Dictionary(uniqueKeysWithValues: pages.map { (LibrarySamples.slug($0), $1) }), now: days(daysAgo))
        return log
    }

    func testAnIssueThatCameOutTodayStandsFirst() {
        let other = begun([9: 4], daysAgo: 2)
        XCTAssertEqual(going(catalog(out: [2: 0]), other, finished: [1: 60]), ["Next: Issue 2", "Page 4 of 12"])
        XCTAssertEqual(going(catalog(out: [2: 5]), other, finished: [1: 60]), ["Page 4 of 12", "Next: Issue 2"],
                       "By the day it came out, among what was read since.")
        XCTAssertEqual(going(catalog(out: [2: 29]), finished: [1: 60]), ["Next: Issue 2"])
        XCTAssertEqual(going(catalog(out: [2: 30]), finished: [1: 60]), [], "Its thirty days are over too.")
    }

    func testWithoutADayOrOutBeforeItIsAsItWas() {
        for out: [Int: Double] in [[:], [2: 300], [2: 60]] {
            XCTAssertEqual(going(catalog(out: out), finished: [1: 60]), [], "Nothing comes back all at once.")
            XCTAssertEqual(going(catalog(out: out), finished: [1: 29]), ["Next: Issue 2"])
            XCTAssertEqual(going(catalog(out: out), begun([9: 4], daysAgo: 2), finished: [1: 5]),
                           ["Page 4 of 12", "Next: Issue 2"], "Its place is the day the one before was finished.")
        }
    }

    func testASeriesPutDownLongAgoStaysThere() {
        XCTAssertEqual(going(catalog(out: [2: 0]), finished: [1: 364]), ["Next: Issue 2"])
        XCTAssertEqual(going(catalog(out: [2: 0]), finished: [1: 400]), [])
        let unknown = [LibrarySamples.slug(1): Date.distantPast]
        XCTAssertNil(LibraryShelves.shelf(.continueReading, in: catalog(out: [2: 0]), reading: ReadingLog(),
                                          finishedAt: unknown, filter: .all, now: now), "Nobody knows when it was finished.")
    }

    func testTakingAnIssueOffIsFinalForThatOne() throws {
        var log = ReadingLog()
        log.remove(LibrarySamples.slug(2), now: days(31))
        log.remove(LibrarySamples.slug(9), now: now)
        log = try JSONDecoder().decode(ReadingLog.self, from: JSONEncoder().encode(log))
        XCTAssertEqual(going(catalog(out: [2: 0]), log, finished: [1: 60]), [], "Also when its day has moved since.")
        XCTAssertEqual(going(catalog(out: [2: 40]), log, finished: [1: 60]), [])
        XCTAssertEqual(going(catalog(out: [2: 40, 3: 0]), log, finished: [1: 60, 2: 20]), ["Next: Issue 3"], "Its successor may.")

        // Issue 2 was taken off, then left the series, and another one is the second issue now.
        let other = LibraryCatalog(members: [LibrarySamples.comic(7, cameOut: days(1)), LibrarySamples.comic(1)], series: [
            LibrarySeries(id: LibrarySamples.slug(50), title: "Night Market", isCollection: false,
                          issues: [(1, 1), (7, 2), (2, 3)].map { .init(comic: LibrarySamples.slug($0), number: $1) })
        ])
        XCTAssertEqual(going(other, log, finished: [1: 60]), ["Next: Issue 2"], "It has come out since.")
        log.remove(LibrarySamples.slug(2), now: now)
        XCTAssertEqual(going(other, log, finished: [1: 60]), [], "What was out then was meant too.")
    }

    func testWhatIsNotOfferedStaysOutOnItsFirstDayToo() {
        let new = catalog(out: [2: 0])
        XCTAssertEqual(going(new.without([LibrarySamples.slug(2)]), finished: [1: 60]), [], "Hidden.")
        XCTAssertEqual(going(catalog(out: [2: 0], ratings: [2: "PG-13"]), finished: [1: 60]), [], "Rated above the first.")
        XCTAssertEqual(going(catalog(out: [2: 0], ratings: [1: "PG-13", 2: "PG-13"]), finished: [1: 60], filter: .kidsFriendly), [])
        XCTAssertEqual(going(catalog(out: [3: 0], missing: [2]), finished: [1: 60]), [], "The one between is not here.")
        XCTAssertEqual(going(new, finished: [1: 60, 2: 50]), [], "It was read before it came out here.")
        var log = begun([2: 4], daysAgo: 0)
        log.opened(LibrarySamples.comic(2), now: now)
        XCTAssertEqual(going(new, log, finished: [1: 60]), ["Page 4 of 12"], "It is begun.")
    }
}
