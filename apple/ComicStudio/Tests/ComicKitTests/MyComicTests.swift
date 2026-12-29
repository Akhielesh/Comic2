import Foundation
import XCTest
@testable import ComicKit

final class MyComicTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    private func stage(_ stage: String, done: String, pages: Int = 0, planned: Int = 0, drawn: Int = 0,
                       current: Int? = nil, extra: String = "", next: String) -> ComicStage? {
        let json = """
        {"v":1,"stage":"\(stage)","done":[\(done)],"pages":\(pages),"planned":\(planned),"drawn":\(drawn),
         "current":\(current ?? drawn),"outOfDate":0,"drawing":0,"withheld":0,"failed":0,"looks":0,"paused":false,
         "next":"\(next)"\(extra)}
        """
        return try? JSONDecoder().decode(ComicStage.self, from: Data(json.utf8))
    }

    func testStagesReadInTheWebsWords() throws {
        let story = try XCTUnwrap(stage("story", done: "", next: "tell_story"))
        XCTAssertEqual([story.word, story.progress], ["Story", "No story yet"])
        let bench = try XCTUnwrap(stage("story", done: "", next: "add_photos"))
        XCTAssertEqual(bench.progress, "No photos yet")
        let style = try XCTUnwrap(stage("style", done: #""story""#, next: "choose_look"))
        XCTAssertEqual([style.word, style.progress], ["Style", "Not chosen yet"])
        let plan = try XCTUnwrap(stage("plan", done: #""story","style""#, pages: 8, planned: 3, next: "plan_rest"))
        XCTAssertEqual([plan.word, plan.progress], ["Planning", "3 of 8 pages planned"])
        let planning = try XCTUnwrap(stage("plan", done: #""story","style""#, next: "follow_planning"))
        XCTAssertEqual(planning.progress, "The Director is planning")
        let ready = try XCTUnwrap(stage("publish", done: #""story","style","plan","draw""#, pages: 1, planned: 1,
                                        drawn: 1, next: "publish"))
        XCTAssertEqual([ready.word, ready.progress], ["Ready to publish", "1 page drawn"])
        let published = try XCTUnwrap(stage("publish", done: #""story","style","plan","draw","publish""#, pages: 6,
                                            planned: 6, drawn: 6, current: 4,
                                            extra: #","redrawing":1,"redrawFailed":1"#, next: "watch_drawing"))
        XCTAssertEqual(published.word, "Published")
        XCTAssertEqual(published.progress, "4 of 6 pages drawn · 1 redrawing · 1 redraw failed")
        let kept = try JSONDecoder().decode(ComicStage.self, from: JSONEncoder().encode(published))
        XCTAssertEqual(kept, published)
    }

    func testAStageThatDoesNotHoldTogetherIsNotShown() {
        XCTAssertNil(stage("draw", done: #""story""#, next: "draw_rest"), "the current step is the first unfinished one")
        XCTAssertNil(stage("draw", done: #""story","style","plan""#, pages: 4, planned: 4, drawn: 5, next: "draw_rest"))
        XCTAssertNil(stage("publish", done: #""story","style","plan","draw""#, pages: 4, planned: 4, drawn: 2,
                           next: "publish"))
        XCTAssertNil(stage("inking", done: "", next: "tell_story"))
    }

    func testSeriesAndCollectionsReadInTheWebsWords() throws {
        func words(_ json: String) -> [String]? {
            (try? JSONDecoder().decode(ComicSet.self, from: Data(json.utf8))).map { [$0.word, $0.progress] }
        }
        XCTAssertEqual(words(#"{"kind":"series","count":3,"wrapper":"zine","family":true}"#), ["Series", "3 issues"])
        XCTAssertEqual(words(#"{"kind":"series","count":1}"#), ["Series", "1 issue"])
        XCTAssertEqual(words(#"{"kind":"collection","count":4,"wrapper":"magazine"}"#), ["Magazine", "4 stories"])
        XCTAssertEqual(words(#"{"kind":"collection","count":1,"family":true}"#), ["Family shelf", "1 story"])
        XCTAssertEqual(words(#"{"kind":"collection","count":2,"wrapper":"scroll"}"#), ["Collection", "2 stories"])
        XCTAssertNil(words(#"{"kind":"shelf","count":2}"#))
        XCTAssertNil(words(#"{"kind":"series","count":101}"#))
        let set = try JSONDecoder().decode(ComicSet.self, from: Data(#"{"kind":"collection","count":4}"#.utf8))
        let comic = MyComic(id: "a", name: "A", updatedAt: now, isPublic: true, pages: 0, drawn: 0, set: set)
        XCTAssertEqual(comic.spokenLabel, "A. Collection, 4 stories.")
        let kept = try JSONDecoder().decode(MyComic.self, from: JSONEncoder().encode(comic))
        XCTAssertEqual(kept, comic)
    }

    func testListingWordsWithoutAStage() {
        func comic(pages: Int?, drawn: Int?) -> MyComic {
            MyComic(id: "a", name: "A", updatedAt: now, pages: pages, drawn: drawn)
        }
        XCTAssertEqual(comic(pages: 0, drawn: 0).progress, "No pages planned yet")
        XCTAssertEqual(comic(pages: 5, drawn: 2).progress, "2 of 5 pages drawn")
        XCTAssertEqual(comic(pages: 5, drawn: 9).progress, "All 5 pages drawn")
        XCTAssertNil(comic(pages: nil, drawn: nil).progress)
    }

    func testEditedWords() {
        let minute: TimeInterval = 60, day: TimeInterval = 86_400
        let cases: [(TimeInterval, String)] = [
            (-500, "edited just now"), (20, "edited just now"), (minute, "edited 1 minute ago"),
            (3 * minute, "edited 3 minutes ago"), (2 * 3600, "edited 2 hours ago"), (day, "edited yesterday"),
            (3 * day, "edited 3 days ago"), (8 * day, "edited last week"), (20 * day, "edited 2 weeks ago"),
            (40 * day, "edited last month"), (100 * day, "edited 3 months ago"), (400 * day, "edited last year"),
            (800 * day, "edited 2 years ago")
        ]
        for (age, words) in cases {
            let comic = MyComic(id: "a", name: "A", updatedAt: now.addingTimeInterval(-age))
            XCTAssertEqual(comic.edited(now: now), words)
        }
    }

    func testOrderAndRefreshRule() {
        let old = MyComic(id: "a", name: "Old", updatedAt: now.addingTimeInterval(-900), needsYou: true)
        let new = MyComic(id: "b", name: "New", updatedAt: now)
        let mid = MyComic(id: "c", name: "Mid", updatedAt: now.addingTimeInterval(-60))
        XCTAssertEqual(MyComic.ordered([mid, new, old]).map(\.id), ["a", "b", "c"])
        XCTAssertTrue(MyComicsRefresh.isDue(lastRead: nil, now: now))
        XCTAssertFalse(MyComicsRefresh.isDue(lastRead: now.addingTimeInterval(-20), now: now))
        XCTAssertTrue(MyComicsRefresh.isDue(lastRead: now.addingTimeInterval(-31), now: now))
        XCTAssertTrue(MyComicsRefresh.isDue(lastRead: now.addingTimeInterval(60), now: now), "the clock was set back")
    }
}
