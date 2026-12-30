import Foundation
import XCTest
@testable import ComicKit

final class ReleaseWordsTests: XCTestCase {
    /// Friday 18 December 2026, 18:00 UTC.
    private let release = Date(timeIntervalSince1970: 1_797_616_800)

    private func words(_ date: Date, _ zone: String, _ locale: String = "en_GB") throws -> ReleaseWords {
        ReleaseWords(date, in: try XCTUnwrap(TimeZone(identifier: zone)), locale: Locale(identifier: locale))
    }

    /// Some systems set the time and its am or pm apart with a narrow space.
    private func plain(_ text: String) -> String {
        text.replacingOccurrences(of: "\u{202F}", with: " ").replacingOccurrences(of: "\u{00A0}", with: " ")
    }

    func testTheDayAndTheTimeAreThePersonsOwn() throws {
        XCTAssertEqual(plain(try words(release, "Europe/London").out), "Out Friday, December 18 at 18:00")
        XCTAssertEqual(plain(try words(release, "America/Los_Angeles").out), "Out Friday, December 18 at 10:00")
        XCTAssertEqual(plain(try words(release, "Asia/Kolkata").out), "Out Friday, December 18 at 23:30")
        XCTAssertEqual(plain(try words(release, "Asia/Tokyo").out), "Out Saturday, December 19 at 03:00", "There it is the next day.")
        XCTAssertEqual(try words(release, "Asia/Tokyo").arrives, "Arrives Sat, Dec 19")
        XCTAssertEqual(plain(try words(release, "Asia/Tokyo").spokenArrival), "Arrives Saturday, December 19 at 03:00")
    }

    /// The End card's line has the day its series' page and the calendar have.
    func testAnIssueArrivesOnThePersonsOwnDay() throws {
        for (zone, day) in [("America/Los_Angeles", "Fri, Dec 18"), ("Asia/Kolkata", "Fri, Dec 18"),
                            ("Asia/Tokyo", "Sat, Dec 19")] {
            let words = try words(release, zone)
            XCTAssertEqual(words.arrival(ofIssue: 4), "Issue 4 arrives " + day)
            XCTAssertEqual(words.arrives, "Arrives " + day)
        }
        XCTAssertEqual(plain(try words(release, "Asia/Tokyo").spokenArrival(ofIssue: 4)),
                       "Issue 4 arrives Saturday, December 19 at 03:00")
    }

    func testTheTimeHasTheDevicesHours() throws {
        XCTAssertEqual(plain(try words(release, "Europe/London", "en_US").out), "Out Friday, December 18 at 6:00 PM")
        XCTAssertEqual(plain(try words(release, "Europe/London", "de_DE").out), "Out Friday, December 18 at 18:00",
                       "The words stay the app's; only the time is the device's.")
        XCTAssertEqual(plain(try words(release, "Europe/London", "en_US@hours=h23").arrives), "Arrives Fri, Dec 18")
    }

    /// Clocks in London went back on 25 October 2026 at 01:00 UTC, and go forward on 28 March 2027 at the same hour.
    func testTheHourFollowsSummerTime() throws {
        let spring = Date(timeIntervalSince1970: 1_806_195_540)
        XCTAssertEqual(plain(try words(spring, "Europe/London").out), "Out Sunday, March 28 at 00:59")
        XCTAssertEqual(plain(try words(spring.addingTimeInterval(120), "Europe/London").out), "Out Sunday, March 28 at 02:01")
        let before = Date(timeIntervalSince1970: 1_792_889_940), after = before.addingTimeInterval(120)
        XCTAssertEqual(plain(try words(before, "Europe/London").out), "Out Sunday, October 25 at 01:59")
        XCTAssertEqual(plain(try words(after, "Europe/London").out), "Out Sunday, October 25 at 01:01")
        XCTAssertEqual(ReleaseWords.wait(until: after, now: before), 120, "The wait is the same two minutes.")
    }

    func testTheWaitEndsWithItsMinute() {
        XCTAssertEqual(ReleaseWords.wait(until: release, now: release.addingTimeInterval(-60)), 60)
        XCTAssertNil(ReleaseWords.wait(until: release, now: release))
        XCTAssertNil(ReleaseWords.wait(until: release, now: release.addingTimeInterval(60)))
    }

    func testTheHeadingNamesTheIssue() {
        func heading(_ stage: ReleaseWords.Stage) -> String { ReleaseWords.heading(stage, issue: 3, of: "Moon Pirates") }
        XCTAssertEqual(heading(.comingSoon), "Coming soon · Issue 3 of Moon Pirates")
        XCTAssertEqual(heading(.almostHere), "Almost here · Issue 3 of Moon Pirates")
        XCTAssertEqual(heading(.outNow), "Out now · Issue 3 of Moon Pirates")
    }

    func testAComicTheServerHoldsBackIsAlmostHereUntilItHasAnotherDate() {
        let release = Date(timeIntervalSince1970: 1_800_000_000)
        func stage(at now: Date, heldBack: Date?) -> ReleaseWords.Stage {
            ReleaseWords.Stage(release: release, now: now, heldBack: heldBack)
        }
        XCTAssertEqual(stage(at: release - 1, heldBack: nil), .comingSoon)
        XCTAssertEqual(stage(at: release, heldBack: nil), .outNow)
        XCTAssertEqual(stage(at: release + 60, heldBack: release), .almostHere)
        XCTAssertEqual(stage(at: release + 60, heldBack: release - 3_600), .outNow, "That was said of the date before.")
        XCTAssertEqual(stage(at: release - 1, heldBack: release), .comingSoon, "The device's clock was set back.")
    }

    func testAComicThatIsNoIssueHasTheWordsAlone() {
        XCTAssertEqual(ReleaseWords.Stage.allCases.map { ReleaseWords.heading($0, issue: nil, of: nil) },
                       ["Coming soon", "Almost here", "Out now"])
        XCTAssertEqual(ReleaseWords.heading(.almostHere, issue: 3, of: nil), "Almost here", "Half of it names nothing.")
    }
}
