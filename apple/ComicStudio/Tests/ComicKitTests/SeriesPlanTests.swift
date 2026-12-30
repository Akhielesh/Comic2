import Foundation
import XCTest
@testable import ComicKit

/// The page of a series or a collection: its button, its rows and its marks.
final class SeriesPlanTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_797_000_000)

    private func slug(_ number: Int) -> String { String(format: "Mp4Issue%09d", number) }

    /// Three issues that are out and one that comes out in a week.
    private func issues() -> [SetIssue] {
        (1...4).map { number in
            SetIssue(slug: slug(number), number: number, title: "Part \(number)", pages: 12, rating: "PG",
                     arrives: number == 4 ? now.addingTimeInterval(7 * 86_400) : nil)
        }
    }

    private func plan(_ marks: [Int: ReadingMark] = [:], of issues: [SetIssue]? = nil, isCollection: Bool = false,
                      showsUpcoming: Bool = true, hidden: Set<String> = []) -> SeriesPlan {
        SeriesPlan(issues ?? self.issues(), isCollection: isCollection, showsUpcoming: showsUpcoming, hidden: hidden,
                   now: now) { marks[$0.number] }
    }

    private func mark(_ page: Int, daysAgo: Double, isFinished: Bool = false) -> ReadingMark {
        ReadingMark(page: page, isFinished: isFinished, readAt: now.addingTimeInterval(-daysAgo * 86_400))
    }

    // MARK: The button

    func testNothingReadStartsWithTheFirstIssue() {
        let plan = plan()
        XCTAssertEqual(plan.start?.title, "Start with Issue 1")
        XCTAssertEqual(plan.start?.issue.slug, slug(1))
        XCTAssertNil(plan.nothingToRead)
        XCTAssertEqual(plan.count, 3)
    }

    func testAnIssueThatWasBegunGoesOnAtItsPage() {
        let plan = plan([1: mark(12, daysAgo: 4, isFinished: true), 3: mark(5, daysAgo: 1), 2: mark(9, daysAgo: 2)])
        XCTAssertEqual(plan.start?.title, "Continue Issue 3, page 5")
        XCTAssertEqual(plan.start?.issue.slug, slug(3))
        XCTAssertEqual(self.plan([2: mark(1, daysAgo: 1)]).start?.title, "Continue Issue 2")
    }

    func testAfterAFinishedIssueComesTheNextOneThatIsOut() {
        XCTAssertEqual(plan([1: mark(12, daysAgo: 1, isFinished: true)]).start?.title, "Read Issue 2")
        // It was begun before: the reader opens it there, so the button says so.
        let begun = plan([1: mark(12, daysAgo: 1, isFinished: true), 2: mark(4, daysAgo: 9)])
        XCTAssertEqual(begun.start?.title, "Continue Issue 2, page 4")
        let again = plan([1: mark(12, daysAgo: 1, isFinished: true), 2: mark(12, daysAgo: 9, isFinished: true)])
        XCTAssertEqual(again.start?.title, "Read Issue 2")
    }

    func testAfterTheLastIssueThatIsOutTheSeriesStartsAgain() {
        XCTAssertEqual(plan([3: mark(12, daysAgo: 1, isFinished: true)]).start?.title, "Start with Issue 1",
                       "Issue 4 is still to come.")
    }

    func testAPlaceWithoutATimeIsOlderThanAnyOther() {
        let old = ReadingMark(page: 6, readAt: nil)
        XCTAssertEqual(plan([3: old]).start?.title, "Continue Issue 3, page 6")
        XCTAssertEqual(plan([3: old, 1: mark(2, daysAgo: 20)]).start?.title, "Continue Issue 1, page 2")
    }

    func testNothingIsOutYet() {
        let later = (1...2).map { SetIssue(slug: slug($0), number: $0, title: "Part", arrives: now.addingTimeInterval(60)) }
        let plan = plan(of: later)
        XCTAssertNil(plan.start)
        XCTAssertEqual(plan.nothingToRead, "No issues are out yet.")
        XCTAssertEqual(plan.rows.count, 2)
        XCTAssertEqual(plan.count, 0)
        XCTAssertEqual(self.plan(of: [], isCollection: true).nothingToRead, "No stories are out yet.")
    }

    func testAnIssueIsOutFromItsMinuteOn() {
        let issue = SetIssue(slug: slug(1), number: 1, title: "Part", arrives: now)
        XCTAssertTrue(issue.isOut(at: now))
        XCTAssertFalse(issue.isOut(at: now.addingTimeInterval(-1)))
    }

    func testAnIssueWithoutADayIsNotOut() {
        let undated = SetIssue(slug: slug(2), number: 2, title: "Part", isUndated: true)
        XCTAssertFalse(undated.isOut(at: .distantFuture))
        let plan = plan(of: [issues()[0], undated])
        XCTAssertEqual(plan.rows.map(\.state), [.unread, .upcoming(nil)])
        XCTAssertEqual(plan.count, 1)
        XCTAssertTrue(SetIssue(slug: slug(2), number: 2, title: "Part", arrives: now, isUndated: true).isOut(at: now),
                      "A day that is there counts.")
    }

    func testAListIsOldOnceOneOfItsDaysHasPassed() {
        let release = now.addingTimeInterval(7 * 86_400)
        XCTAssertFalse(SeriesPlan.isOutdated(issues(), now: now))
        XCTAssertFalse(SeriesPlan.isOutdated(issues(), now: release.addingTimeInterval(-1)))
        XCTAssertTrue(SeriesPlan.isOutdated(issues(), now: release))
        XCTAssertFalse(SeriesPlan.isOutdated([], now: now))
    }

    func testACollectionAlwaysStartsReading() {
        let plan = plan([2: mark(5, daysAgo: 1)], isCollection: true)
        XCTAssertEqual(plan.start?.title, "Start reading")
        XCTAssertEqual(plan.start?.issue.slug, slug(1))
    }

    // MARK: The rows

    func testRowsSayHowFarThePersonIs() {
        let plan = plan([1: mark(12, daysAgo: 3, isFinished: true), 2: mark(5, daysAgo: 1), 3: mark(1, daysAgo: 1)])
        XCTAssertEqual(plan.rows.map(\.label), ["Issue 1", "Issue 2", "Issue 3", "Issue 4"])
        XCTAssertEqual(plan.rows.map(\.state), [.read, .begun("Page 5 of 12"), .unread,
                                                .upcoming(now.addingTimeInterval(7 * 86_400))])
        XCTAssertEqual(plan.rows.map(\.isUpcoming), [false, false, false, true])
        XCTAssertEqual(plan.rows[0].issue.facts, "12 pages · Rated PG")
        // The list was written before the comic grew.
        XCTAssertEqual(self.plan([2: mark(14, daysAgo: 1)]).rows[1].state, .begun("Page 14"))
    }

    func testWhatIsStillToComeCanStayOffThePage() {
        XCTAssertEqual(plan(showsUpcoming: false).rows.map(\.issue.number), [1, 2, 3])
        let collection = plan(isCollection: true)
        XCTAssertEqual(collection.rows.map(\.label), ["Story 1", "Story 2", "Story 3"], "A collection never shows them.")
    }

    func testHiddenIssuesAreLeftOut() {
        let plan = plan([1: mark(5, daysAgo: 1)], hidden: [slug(1)])
        XCTAssertEqual(plan.rows.map(\.issue.number), [2, 3, 4])
        XCTAssertEqual(plan.start?.title, "Start with Issue 2")
        XCTAssertEqual(plan.count, 3, "The series still has as many.")
        let all = self.plan(hidden: [slug(1), slug(2), slug(3)])
        XCTAssertNil(all.start)
        XCTAssertEqual(all.nothingToRead, "You’ve hidden the issues that are out.")
    }

    func testABlockedCreatorsSeriesListsNothing() {
        // The block's own list has the issues that are out, and not the one still to come.
        let out = Set([slug(1), slug(2), slug(3)])
        for (isCollection, words) in [(false, "You’ve blocked the creator of this series."),
                                      (true, "You’ve blocked the creator of this collection.")] {
            let plan = SeriesPlan(issues(), isCollection: isCollection, hidden: out, isBlocked: true, now: now) { _ in nil }
            XCTAssertEqual(plan.rows, [])
            XCTAssertNil(plan.start)
            XCTAssertEqual(plan.nothingToRead, words)
            XCTAssertEqual(plan.count, 3)
        }
    }

    func testAnUnlistedSeriesHasNoMarks() {
        // The page passes none, because nothing of it is remembered.
        let plan = SeriesPlan(issues(), isCollection: false, now: now) { _ in nil }
        XCTAssertEqual(plan.start?.title, "Start with Issue 1")
        XCTAssertEqual(plan.rows.prefix(3).map(\.state), [.unread, .unread, .unread])
    }

    func testWhichIssueItIs() {
        XCTAssertEqual(SeriesPlan.position(2, of: 4), "Issue 2 of 4")
        XCTAssertEqual(SeriesPlan.position(5, of: 4), "Issue 5", "The count was written before issue 5 was out.")
    }

    func testTheLineUnderTheTitle() {
        XCTAssertEqual(SeriesPlan.facts(isCollection: false, count: 4, rating: "PG"), "Series · 4 issues · Rated PG")
        XCTAssertEqual(SeriesPlan.facts(isCollection: true, count: 1, rating: nil), "Collection · 1 story")
        XCTAssertEqual(SeriesPlan.facts(isCollection: false, count: 0, rating: nil), "Series")
        XCTAssertEqual(SetIssue(slug: slug(1), number: 1, title: "Part", pages: 0).facts, nil)
        XCTAssertEqual(SetIssue(slug: slug(1), number: 1, title: "Part", pages: 1).facts, "1 page")
    }

    // MARK: A mark

    private func record(_ change: (inout ReadingRecord) -> Void) -> ReadingRecord {
        var record = ReadingRecord()
        change(&record)
        return record
    }

    func testAMarkIsTheNewerOfTheTwoPlaces() throws {
        let here = record { $0.read(page: 5, edition: "en", now: now) }
        func account(_ page: Int, after seconds: TimeInterval) throws -> SyncedPlace {
            try XCTUnwrap(SyncedPlace(comic: slug(1), page: page, lastPage: 12, readAt: now.addingTimeInterval(seconds), revision: 1))
        }
        XCTAssertEqual(ReadingMark(record: here, earlierPage: 5, account: try account(9, after: 60), lastPage: 12)?.page, 9)
        XCTAssertEqual(ReadingMark(record: here, earlierPage: 5, account: try account(9, after: -60), lastPage: 12)?.page, 5)
        XCTAssertEqual(ReadingMark(record: here, earlierPage: 5, account: try account(12, after: 60), lastPage: 12)?.isFinished, true)
        XCTAssertEqual(ReadingMark(record: nil, earlierPage: nil, account: try account(3, after: 0), lastPage: nil)?.page, 3)
    }

    func testAFinishedComicIsMarkedAndOneThatWasOnlyOpenedIsNot() {
        let finished = record { $0.read(page: 12, edition: "en", now: now); $0.finish(now: now) }
        XCTAssertEqual(ReadingMark(record: finished, earlierPage: nil, account: nil, lastPage: 12)?.isFinished, true)
        let opened = record { $0.open(page: 0, edition: "en", endReached: false, readAt: nil) }
        XCTAssertNil(ReadingMark(record: opened, earlierPage: 0, account: nil, lastPage: 12))
        XCTAssertNil(ReadingMark(record: nil, earlierPage: nil, account: nil, lastPage: 12))
        // A place of an earlier version, on the last page and before it.
        XCTAssertEqual(ReadingMark(record: nil, earlierPage: 12, account: nil, lastPage: 12)?.isFinished, true)
        XCTAssertEqual(ReadingMark(record: nil, earlierPage: 7, account: nil, lastPage: 12), ReadingMark(page: 7, readAt: nil))
    }
}
