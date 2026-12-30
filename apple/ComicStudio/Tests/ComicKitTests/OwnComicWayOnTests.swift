import Foundation
import XCTest
@testable import ComicKit

final class OwnComicWayOnTests: XCTestCase {
    private let id = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"
    private var place: String { "/?view=studio&id=" + id }

    private func comic(next: String?, id: String? = nil, isWorking: Bool = false) throws -> MyComic {
        let stage = try next.map { next in
            try JSONDecoder().decode(ComicStage.self, from: Data("""
            {"v":1,"stage":"draw","done":["story","style","plan"],"pages":4,"planned":4,"drawn":2,"current":2,
             "outOfDate":0,"drawing":0,"withheld":0,"failed":0,"looks":0,"paused":false,"next":"\(next)"}
            """.utf8))
        }
        return MyComic(id: id ?? self.id, name: "Night Market", updatedAt: Date(timeIntervalSince1970: 1_800_000_000),
                       pages: 4, drawn: 2, stage: stage, isWorking: isWorking)
    }

    private func way(in comics: [MyComic]?, isCurrent: Bool = true, isOffline: Bool = false,
                     isOverStudio: Bool = false) throws -> OwnComicWayOn {
        OwnComicWayOn(after: try XCTUnwrap(UUID(uuidString: id)), in: comics, isCurrent: isCurrent, isOffline: isOffline,
                      isOverStudio: isOverStudio)
    }

    func testACurrentListNamesTheStepAsTheCardDoes() throws {
        let market = try comic(next: "review_estimate")
        let other = try comic(next: "draw_rest", id: "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee")
        let way = try way(in: [other, market])
        XCTAssertEqual(way.words, "Next: review the estimate")
        XCTAssertEqual(way.words, market.nextStep?.words)
        XCTAssertEqual(way.hint, market.nextStep?.hint)
        XCTAssertEqual(way.path?.string, place + "&task=conversation")
        XCTAssertEqual(way.names, ["Next: review the estimate", "Studio", "Next"])
        XCTAssertTrue(way.isOn)
    }

    func testWorkUnderWayHasTheStepOfTheCardToo() throws {
        let way = try way(in: [comic(next: "watch_drawing", isWorking: true)])
        XCTAssertEqual(way.words, "Next: watch the pages draw")
        XCTAssertEqual(way.path?.string, place + "&task=pages")
    }

    func testWithoutAStepItOpensTheStudio() throws {
        let plain = try way(in: [comic(next: "read")])
        XCTAssertEqual(plain.words, "Open in the studio")
        XCTAssertEqual(plain.names, ["Open in the studio", "Studio", "Next"])
        XCTAssertEqual(plain.path?.string, place, "the comic as it was left, on no step")
        XCTAssertTrue(plain.isOn)
        // Not on the list, no list yet, and a comic whose stage is not saved.
        for comics in [[], nil, [try comic(next: nil)]] as [[MyComic]?] {
            XCTAssertEqual(try way(in: comics), plain)
        }
    }

    func testAnOldListNamesNoStep() throws {
        let market = try comic(next: "review_estimate")
        XCTAssertEqual(try way(in: [market], isCurrent: false), try way(in: nil),
                       "the step may be done by now")
    }

    func testWithoutAConnectionItSaysTheSameAndIsOff() throws {
        let market = try comic(next: "review_estimate")
        for isCurrent in [true, false] {
            let on = try way(in: [market], isCurrent: isCurrent)
            let off = try way(in: [market], isCurrent: isCurrent, isOffline: true)
            XCTAssertFalse(off.isOn)
            XCTAssertEqual([off.words, off.hint], [on.words, on.hint])
            XCTAssertEqual(off.path, on.path)
            XCTAssertNotEqual(off, on, "the card has to see the difference")
        }
    }

    func testOverTheStudioItOnlyLeadsBack() throws {
        let market = try comic(next: "review_estimate")
        let back = try way(in: [market], isOverStudio: true)
        XCTAssertEqual(back.words, "Back to the studio")
        XCTAssertNil(back.path, "the studio stays as it was left")
        XCTAssertTrue(back.isOn)
        for (isCurrent, isOffline) in [(true, true), (false, false), (false, true)] {
            XCTAssertEqual(try way(in: [market], isCurrent: isCurrent, isOffline: isOffline, isOverStudio: true), back,
                           "the way back needs neither the list nor a connection")
        }
    }

    /// Whatever waits, the address holds the comic and at most the step's task.
    func testThePlaceCarriesNothingElse() throws {
        let steps = ["review_estimate", "review_work_plan", "resume_work_plan", "answer_director", "top_up", "resume_draft",
                     "tell_story", "follow_planning", "choose_look", "pick_look", "plan_pages", "plan_rest", "review_plan",
                     "watch_drawing", "draw_pages", "draw_rest", "publish", "update_published", "see_paused", "add_photos",
                     "read_book", "check_words", "see_cast", "make_storyboard", "review_storyboard", "draw_book", "read"]
        for next in steps {
            let comic = try comic(next: next)
            let path = try XCTUnwrap(try way(in: [comic]).path, next)
            let task = comic.nextStep?.task
            XCTAssertEqual(path.string, place + (task.map { "&task=" + $0.rawValue } ?? ""), next)
            XCTAssertEqual(path, StudioPath(comic.studioPath(on: task)), "\(next): the place the card opens")
            XCTAssertNotEqual(task, .premiere, next)
        }
    }
}
