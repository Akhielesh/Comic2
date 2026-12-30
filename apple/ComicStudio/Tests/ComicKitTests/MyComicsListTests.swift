import Foundation
import XCTest
@testable import ComicKit

/// What My comics says and does with its list: work under way, reading, the comic opened from it, and coming back.
final class MyComicsListTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private let slug = "AbCdEfGhIjKlMnOp1"

    /// A comic with four planned pages, at the drawing.
    private func stage(drawn: Int, drawing: Int = 0, next: String = "draw_rest") throws -> ComicStage {
        let isDrawn = drawn == 4
        let json = """
        {"v":1,"stage":"\(isDrawn ? "publish" : "draw")","done":["story","style","plan"\(isDrawn ? #","draw""# : "")],
         "pages":4,"planned":4,"drawn":\(drawn),"current":\(drawn),"outOfDate":0,"drawing":\(drawing),"withheld":0,
         "failed":0,"looks":0,"paused":false,"next":"\(next)"}
        """
        return try JSONDecoder().decode(ComicStage.self, from: Data(json.utf8))
    }

    private func comic(_ id: String = "a", _ name: String = "Night Train", drawn: Int = 2, drawing: Int = 0,
                       needsYou: Bool = false, isWorking: Bool = false, age: TimeInterval = 0,
                       next: String = "draw_rest") throws -> MyComic {
        MyComic(id: id, name: name, updatedAt: now.addingTimeInterval(-age),
                stage: try stage(drawn: drawn, drawing: drawing, next: next), needsYou: needsYou, isWorking: isWorking)
    }

    private func series() throws -> ComicSet {
        try JSONDecoder().decode(ComicSet.self, from: Data(#"{"kind":"series","count":2}"#.utf8))
    }

    // MARK: Work under way

    func testWorkUnderWayIsSaidOnlyOfAListReadJustNow() throws {
        let drawing = try comic(drawing: 1, isWorking: true)
        XCTAssertEqual(drawing.word(isCurrent: true), "Drawing now")
        XCTAssertEqual(drawing.progress(isCurrent: true), "2 of 4 pages drawn, 1 being drawn")
        XCTAssertEqual(drawing.spokenLabel(isCurrent: true),
                       "Night Train. Drawing now, 2 of 4 pages drawn, 1 being drawn.")
        XCTAssertEqual(drawing.drawnPart(isCurrent: true), 0.5)
        XCTAssertEqual(drawing.word(isCurrent: false), "Drawing")
        XCTAssertEqual(drawing.progress(isCurrent: false), "2 of 4 pages drawn")
        XCTAssertEqual(drawing.spokenLabel, "Night Train. Drawing, 2 of 4 pages drawn.")
        XCTAssertNil(drawing.drawnPart(isCurrent: false))
        XCTAssertEqual(try comic(isWorking: true).progress(isCurrent: true), "2 of 4 pages drawn", "never “0 being drawn”")
    }

    func testWhatWaitsForThePersonComesBeforeTheWork() throws {
        let waiting = try comic(drawing: 1, needsYou: true, isWorking: true)
        XCTAssertEqual(waiting.word(isCurrent: true), "Drawing")
        XCTAssertNil(waiting.drawnPart(isCurrent: true))
        XCTAssertEqual(waiting.spokenLabel(isCurrent: true), "Night Train. Needs you. Drawing, 2 of 4 pages drawn.")
    }

    func testWorkBeforeTheDrawingHasNoBar() throws {
        let planning = MyComic(id: "a", name: "A", updatedAt: now, pages: 0, drawn: 0, isWorking: true)
        XCTAssertEqual(planning.word(isCurrent: true), "Working now")
        XCTAssertNil(planning.drawnPart(isCurrent: true))
        let set = MyComic(id: "a", name: "A", updatedAt: now, set: try series(), isWorking: true)
        XCTAssertEqual(set.word(isCurrent: true), "Series")
    }

    func testTheOrderIsWhatWaitsThenWhatIsWorkedOnThenTheNewest() throws {
        let list = [
            try comic("new"), try comic("working", isWorking: true, age: 500), try comic("waiting", needsYou: true, age: 900),
            try comic("both", needsYou: true, isWorking: true, age: 950)
        ]
        XCTAssertEqual(MyComic.ordered(list).map(\.id), ["waiting", "both", "working", "new"])
    }

    // MARK: Reading

    func testAComicCanBeReadOnceAPageIsDrawn() throws {
        XCTAssertNil(try comic(drawn: 0).reading)
        XCTAssertEqual(try comic(drawn: 1).reading, .own)
        XCTAssertNil(MyComic(id: "a", name: "A", updatedAt: now).reading)
        XCTAssertEqual(MyComic(id: "a", name: "A", updatedAt: now, pages: 3, drawn: 1).reading, .own)
        XCTAssertNil(MyComic(id: "a", name: "A", updatedAt: now, pages: 3, drawn: 1, set: try series()).reading)
    }

    func testAPublishedComicIsReadAtItsLink() throws {
        let comic = MyComic(id: "a", name: "A", updatedAt: now, isPublic: true, slug: slug)
        XCTAssertEqual(comic.reading, .published(try XCTUnwrap(comic.link)))
        // It keeps the name of a link it no longer has.
        XCTAssertEqual(MyComic(id: "a", name: "A", updatedAt: now, slug: slug, pages: 2, drawn: 2).reading, .own)
    }

    func testReadStandsBesideReadAndPublishWhichOpensTheStudio() throws {
        let finished = try comic(drawn: 4, next: "publish")
        XCTAssertEqual(finished.reading, .own)
        XCTAssertEqual(finished.nextStep?.task, .read)
    }

    func testAHandmadeBookOnTheBenchIsReadThere() throws {
        XCTAssertNil(try comic(drawn: 2, next: "draw_book").reading)
        XCTAssertNil(try comic(drawn: 2, next: "review_storyboard").reading)
        XCTAssertEqual(try comic(drawn: 4, next: "publish").reading, .own)
    }

    // MARK: The comic opened from the list

    func testTheOpenedComicKeepsItsPlace() throws {
        let waiting = try comic("a", needsYou: true), other = try comic("b", age: 60), last = try comic("c", age: 90)
        let held = try XCTUnwrap(HeldComic("a", in: [waiting, other, last]))
        let done = try comic("a", age: 300)
        let newList = MyComic.ordered([done, other, last])
        XCTAssertEqual(newList.map(\.id), ["b", "c", "a"])
        XCTAssertEqual(held.holding(in: newList, of: newList).map(\.id), ["a", "b", "c"])
        XCTAssertEqual(held.holding(in: [], of: newList).map(\.id), ["a"], "also where the filter no longer takes it")
        XCTAssertEqual(held.holding(in: [other], of: [other, last]).map(\.id), ["b"], "one that was deleted is gone")
        XCTAssertEqual(HeldComic("c", in: [waiting, other, last])?.holding(in: [last], of: [last]).map(\.id), ["c"])
        XCTAssertNil(HeldComic("z", in: [waiting]))
    }

    // MARK: While you were away

    func testOneComicSaysWhatHappenedToIt() throws {
        func line(_ before: MyComic, _ after: MyComic) -> String? { WhileAway.line(from: [before], to: [after]) }
        let start = try comic(drawn: 1)
        XCTAssertEqual(line(start, try comic(drawn: 3)), "While you were away: Night Train finished 2 pages.")
        XCTAssertEqual(line(start, try comic(drawn: 2)), "While you were away: Night Train finished 1 page.")
        XCTAssertEqual(line(start, try comic(drawn: 4, next: "publish")), "While you were away: Night Train is ready to read.")
        XCTAssertEqual(line(start, try comic(drawn: 3, needsYou: true)), "While you were away: Night Train needs you.")
        XCTAssertEqual(line(try comic(drawn: 1, needsYou: true), try comic(drawn: 3, needsYou: true)),
                       "While you were away: Night Train finished 2 pages.", "it needed them before they left")
        XCTAssertEqual(line(start, try comic(drawn: 4, next: "draw_book")),
                       "While you were away: Night Train finished 3 pages.", "a book on the bench is not read yet")
    }

    func testNothingIsSaidOfWhatTheListsDoNotProve() throws {
        let start = try comic(drawn: 2)
        XCTAssertNil(WhileAway.line(from: [start], to: [start]))
        XCTAssertNil(WhileAway.line(from: [start], to: [try comic(drawn: 1)]), "pages that went are no news")
        XCTAssertNil(WhileAway.line(from: [], to: [try comic(drawn: 4, needsYou: true)]), "a first appearance")
        let unknown = MyComic(id: "a", name: "Night Train", updatedAt: now)
        XCTAssertNil(WhileAway.line(from: [unknown], to: [start]), "nothing was known of its pages")
        XCTAssertNil(WhileAway.line(from: [start], to: [try comic(drawn: 2, isWorking: true)]))
    }

    func testOfSeveralComicsTheOneThatMattersMostIsNamed() throws {
        func line(_ after: [MyComic]) throws -> String? {
            let before = try ["pages", "ready", "market", "harbour", "still"].map { try comic($0, drawn: 1) }
            return WhileAway.line(from: before, to: after)
        }
        let pages = try comic("pages", "Night Train", drawn: 3)
        let ready = try comic("ready", "The Paper Boat", drawn: 4, next: "publish")
        let market = try comic("market", "Night Market", drawn: 1, needsYou: true)
        let harbour = try comic("harbour", "Harbour Lights", drawn: 1, needsYou: true)
        let still = try comic("still", "Quiet", drawn: 1)
        XCTAssertEqual(try line([pages, market, still]),
                       "While you were away: Night Market needs you, and 1 more moved on.")
        XCTAssertEqual(try line([pages, ready, harbour, market, still]),
                       "While you were away: Harbour Lights needs you, and 3 more moved on.", "the first of two in the list")
        XCTAssertEqual(try line([pages, still, ready]),
                       "While you were away: The Paper Boat is ready to read, and 1 more moved on.")
        XCTAssertEqual(try line([pages, try comic("ready", "The Paper Boat", drawn: 2)]),
                       "While you were away: Night Train finished 2 pages, and 1 more moved on.")
    }

    func testOnlyALongAbsenceIsToldAndOnlyOnce() {
        var absence = MyComicsAbsence()
        XCTAssertFalse(absence.readList(), "the first list has nothing to compare with")
        absence.leave(at: now)
        absence.comeBack(at: now.addingTimeInterval(299))
        XCTAssertFalse(absence.readList())
        absence.leave(at: now)
        absence.comeBack(at: now.addingTimeInterval(300))
        // Out again before My comics was looked at: what happened is still untold.
        absence.leave(at: now.addingTimeInterval(310))
        absence.comeBack(at: now.addingTimeInterval(320))
        XCTAssertTrue(absence.readList())
        XCTAssertFalse(absence.readList())
        absence.leave(at: now)
        absence.comeBack(at: now.addingTimeInterval(-900))
        XCTAssertFalse(absence.readList(), "the clock was set back")
    }

    func testWhatWasDoneInTheStudioIsNoNews() {
        var absence = MyComicsAbsence()
        _ = absence.readList()
        absence.openStudio()
        absence.leave(at: now)
        absence.comeBack(at: now.addingTimeInterval(3_600))
        XCTAssertFalse(absence.readList(), "the list was older than what they did there")
        absence.leave(at: now)
        absence.comeBack(at: now.addingTimeInterval(3_600))
        XCTAssertTrue(absence.readList())
    }

    func testAnAbsenceOutlivesTheApp() throws {
        var absence = MyComicsAbsence()
        _ = absence.readList()
        absence.leave(at: now)
        var kept = try JSONDecoder().decode(MyComicsAbsence.self, from: JSONEncoder().encode(absence))
        kept.comeBack(at: now.addingTimeInterval(86_400))
        XCTAssertTrue(kept.readList())
    }
}
