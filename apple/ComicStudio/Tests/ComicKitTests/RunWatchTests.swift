import Foundation
import XCTest
@testable import ComicKit

final class RunWatchTests: XCTestCase {
    private let comicID = UUID(uuidString: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee")!

    private func run(_ id: String = "card-1", _ kind: StudioRun.Kind = .pages, done: Int, of total: Int,
                     phase: StudioRun.Phase = .progress, needsYou: Bool = false) -> StudioRun {
        StudioRun(comicID: comicID, runID: id, kind: kind, phase: phase, done: done, total: total, needsYou: needsYou)
    }

    /// A comic as My comics reads it. `waiting` pages are being drawn, and `redrawing` ones are being drawn again.
    private func comic(pages: Int, drawn: Int, waiting: Int = 0, redrawing: Int = 0, failed: Int = 0,
                       isIssue: Bool = false, needsYou: Bool = false, isWorking: Bool = false) throws -> MyComic {
        let steps = drawn == pages ? #"["story","style","plan","draw"]"# : #"["story","style","plan"]"#
        let stage = try JSONDecoder().decode(ComicStage.self, from: Data("""
        {"v":1,"stage":"\(drawn == pages ? "publish" : "draw")","done":\(steps),"pages":\(pages),"planned":\(pages),
         "drawn":\(drawn),"current":\(drawn - redrawing),"outOfDate":0,"drawing":\(waiting),"redrawing":\(redrawing),
         "withheld":0,"failed":\(failed),"looks":0,"paused":false,"next":"watch_drawing"}
        """.utf8))
        return MyComic(id: comicID.uuidString.lowercased(), name: "Night Market", updatedAt: Date(), stage: stage,
                       isIssue: isIssue, needsYou: needsYou, isWorking: isWorking)
    }

    private func words(_ watch: RunWatch) -> String { RunLine.working(watch, title: "Night Market").words }

    private func ended(_ watch: RunWatch, _ comic: MyComic?) -> String {
        RunLine.ended(watch, comic: comic, title: "Night Market").words
    }

    private func change(_ revision: Int, _ changes: LiveWorkNews.Change...) -> LiveWorkNews {
        .changed(revision: revision, changes)
    }

    // MARK: Counting

    func testTheCountGoesOnFromTheStudios() throws {
        var watch = RunWatch(run(done: 2, of: 8))
        XCTAssertEqual(words(watch), "Drawing page 3 of 8")
        watch.hear(.joined(revision: 40))
        watch.hear(change(41, .picture(.page("p3"), .drawing)))
        XCTAssertEqual(words(watch), "Drawing page 3 of 8")
        watch.hear(change(42, .picture(.page("p3"), .drawn)))
        watch.hear(change(43, .picture(.page("p4"), .failed)))
        XCTAssertEqual(words(watch), "Drawing page 5 of 8")
        watch.hear(change(44, .picture(.page("p3"), .drawn)))
        XCTAssertEqual(words(watch), "Drawing page 5 of 8", "A page counts once.")
        XCTAssertEqual(watch.known.done, 4)
        for page in 5...8 { watch.hear(change(40 + page, .picture(.page("p\(page)"), .drawn))) }
        XCTAssertEqual(words(watch), "Drawing page 8 of 8", "Never page 9 of 8.")
        XCTAssertEqual(ended(watch, try comic(pages: 8, drawn: 7, failed: 1)), "7 pages drawn")
    }

    func testTheStudiosOwnLateNewsNeverCountsAPageTwice() {
        var watch = RunWatch(run(done: 2, of: 8))
        watch.hear(.joined(revision: 1))
        watch.hear(change(2, .picture(.page("p3"), .drawn)))
        watch.hear(run(done: 3, of: 8))
        XCTAssertEqual(words(watch), "Drawing page 4 of 8")
        watch.hear(run(done: 4, of: 8))
        XCTAssertEqual(words(watch), "Drawing page 5 of 8")
        watch.hear(change(3, .picture(.page("p4"), .drawn)))
        XCTAssertEqual(words(watch), "Drawing page 5 of 8")
        watch.hear(run(done: 2, of: 8))
        XCTAssertEqual(words(watch), "Drawing page 5 of 8", "It never goes back.")
    }

    func testAPageDrawnAgainBesideTheRunIsNotOneOfItsPages() {
        var watch = RunWatch(run(done: 2, of: 8))
        watch.hear(.joined(revision: 1))
        watch.hear(change(2, .picture(.page("p1"), .queued), .picture(.cover, .queued)))
        watch.hear(change(3, .picture(.page("p1"), .drawn), .picture(.cover, .drawn)))
        XCTAssertEqual(words(watch), "Drawing page 3 of 8")
    }

    func testTheCoverIsNoPage() throws {
        var watch = RunWatch(run(done: 2, of: 9))
        watch.read(try comic(pages: 8, drawn: 2, waiting: 6))
        XCTAssertEqual(words(watch), "Drawing page 3 of 8")
        watch.hear(.joined(revision: 1))
        watch.hear(change(2, .picture(.cover, .drawn)))
        XCTAssertEqual(words(watch), "Drawing page 3 of 8")
        var alone = RunWatch(run(kind: .cover, done: 0, of: 1))
        XCTAssertEqual(words(alone), "Drawing the cover")
        alone.hear(.joined(revision: 1))
        XCTAssertEqual(ended(alone, nil), "Drawing finished")
        alone.hear(change(2, .picture(.cover, .drawn)))
        XCTAssertEqual(ended(alone, nil), "Cover drawn")
    }

    private func run(kind: StudioRun.Kind, done: Int, of total: Int) -> StudioRun {
        run("other", kind, done: done, of: total)
    }

    // MARK: Missing something

    func testAfterAGapThereIsNoCountUntilSomethingSaysWhereItIs() throws {
        var watch = RunWatch(run(done: 2, of: 8))
        watch.hear(.joined(revision: 10))
        watch.hear(change(11, .picture(.page("p3"), .drawn)))
        watch.stopListening()
        watch.hear(.joined(revision: 11))
        XCTAssertEqual(words(watch), "Drawing page 4 of 8", "The same revision: nothing was missed.")
        watch.stopListening()
        watch.hear(.joined(revision: 19))
        XCTAssertEqual(words(watch), "Drawing…")
        watch.hear(change(20, .picture(.page("p6"), .drawn)))
        XCTAssertEqual(words(watch), "Drawing…", "One more page, but of how many is not known.")
        // Pages 7 and 8 are still to come.
        watch.read(try comic(pages: 8, drawn: 6, waiting: 2))
        XCTAssertEqual(words(watch), "Drawing page 7 of 8")
        watch.hear(change(21, .picture(.page("p7"), .drawn)))
        XCTAssertEqual(words(watch), "Drawing page 8 of 8")
    }

    func testCountsThatAreNotThisRunsSayNothing() throws {
        var watch = RunWatch(run(done: 1, of: 3))
        watch.stopListening()
        watch.hear(.joined(revision: 1))
        XCTAssertEqual(words(watch), "Drawing…", "It left before the stream was open.")
        watch.read(try comic(pages: 8, drawn: 0, waiting: 8))
        XCTAssertEqual(words(watch), "Drawing…")
        watch.read(try comic(pages: 8, drawn: 8))
        XCTAssertEqual(words(watch), "Drawing…")
        XCTAssertEqual(ended(watch, nil), "Drawing finished", "Not a number the app does not know.")
        XCTAssertEqual(ended(watch, try comic(pages: 8, drawn: 5)), "Drawing finished")
    }

    func testOldNewsOfTheStudioSaysNoCount() throws {
        var watch = RunWatch(run(done: 2, of: 8), isCurrent: false)
        XCTAssertEqual(words(watch), "Drawing…", "It ran on while the app followed another comic.")
        XCTAssertTrue(watch.hasLostCount)
        watch.hear(.joined(revision: 4))
        watch.read(try comic(pages: 8, drawn: 6, waiting: 2))
        XCTAssertEqual(words(watch), "Drawing page 7 of 8")
        XCTAssertFalse(watch.hasLostCount)
        XCTAssertFalse(RunWatch(run("t", .translate, done: 0, of: 9), isCurrent: false).hasLostCount,
                       "My comics has no count of a translation.")
    }

    // MARK: The next run

    func testTheNextRunOfTheComicTakesTheLine() throws {
        var watch = RunWatch(run(done: 2, of: 3))
        watch.hear(.joined(revision: 1))
        watch.hear(change(2, .picture(.page("p3"), .drawn)))
        // An old message sent again names a run nobody waits for.
        watch.hear(change(3, .pictureRun(id: "card-0", pictures: [.page("p1")])))
        XCTAssertEqual(watch.run.runID, "card-1")
        watch.hear(change(4, .picture(.page("p4"), .queued), .picture(.page("p5"), .queued), .picture(.cover, .queued)))
        watch.hear(change(5, .picture(.page("p4"), .drawn)))
        watch.hear(change(6, .pictureRun(id: "card-2", pictures: [.page("p4"), .page("p5"), .cover])))
        XCTAssertEqual(words(watch), "Drawing page 2 of 2")
        watch.hear(run(done: 3, of: 3, phase: .settled))
        XCTAssertEqual(watch.run.runID, "card-2", "Late news of the run before it.")
        watch.hear(run("card-2", done: 1, of: 3))
        XCTAssertEqual(words(watch), "Drawing page 2 of 2")
        watch.hear(change(7, .picture(.page("p5"), .failed), .picture(.cover, .drawn)))
        XCTAssertEqual(ended(watch, try comic(pages: 5, drawn: 4, failed: 1)), "1 page drawn")
    }

    func testARunTheStudioTellsOfAfterItClosed() {
        var watch = RunWatch(run(done: 3, of: 3))
        watch.hear(.joined(revision: 1))
        watch.hear(run("card-2", done: 1, of: 5, phase: .started))
        XCTAssertEqual(words(watch), "Drawing page 2 of 5")
        var elsewhere = RunWatch(run(done: 1, of: 3))
        elsewhere.hear(StudioRun(comicID: UUID(), runID: "z", kind: .cover, phase: .started, done: 0, total: 1,
                                 needsYou: true))
        XCTAssertEqual(elsewhere, RunWatch(run(done: 1, of: 3)), "Another comic's news is not this one's.")
    }

    func testARunThatWasStoppedDrewWhatItDrew() throws {
        var watch = RunWatch(run(done: 1, of: 3))
        watch.hear(.joined(revision: 1))
        watch.hear(change(2, .picture(.page("p2"), .drawn), .picture(.page("p3"), .putBack)))
        XCTAssertEqual(ended(watch, try comic(pages: 8, drawn: 5)), "2 pages drawn")
        var nothing = RunWatch(run(done: 0, of: 1))
        nothing.hear(.joined(revision: 1))
        nothing.hear(change(2, .picture(.page("p2"), .failed)))
        let line = RunLine.ended(nothing, comic: try comic(pages: 8, drawn: 5), title: "Night Market")
        XCTAssertEqual(line.words, "Nothing was drawn. Open it to see why.")
        XCTAssertEqual(line.shortWords, "Nothing was drawn")
        XCTAssertEqual(line.spoken, "Night Market, drawing stopped")
    }

    // MARK: Found in My comics

    func testAComicFoundBeingDrawnIsCountedFromTheList() throws {
        var whole = try XCTUnwrap(RunWatch(foundIn: comic(pages: 8, drawn: 2, waiting: 6, isWorking: true)))
        XCTAssertEqual(words(whole), "Drawing page 3 of 8")
        XCTAssertFalse(whole.isToldOf)
        XCTAssertFalse(whole.hasLostCount)
        whole.hear(.joined(revision: 40))
        whole.hear(change(41, .picture(.page("p3"), .drawn)))
        XCTAssertEqual(words(whole), "Drawing page 4 of 8")
        XCTAssertEqual(ended(whole, try comic(pages: 8, drawn: 8)), "8 pages drawn")

        let few = try XCTUnwrap(RunWatch(foundIn: comic(pages: 8, drawn: 4, waiting: 2, isWorking: true)))
        XCTAssertEqual(words(few), "Drawing page 1 of 2", "Two pages nobody asked for yet are not in it.")
        let again = try XCTUnwrap(RunWatch(foundIn: comic(pages: 8, drawn: 8, redrawing: 2, isWorking: true)))
        XCTAssertEqual(words(again), "Drawing page 7 of 8")
        XCTAssertNotNil(RunWatch(foundIn: try comic(pages: 8, drawn: 2, waiting: 6, isIssue: true, isWorking: true)),
                        "An issue of a series is a comic like any other.")
    }

    func testACoverBesideTheFoundPagesIsNoneOfThem() throws {
        var watch = try XCTUnwrap(RunWatch(foundIn: comic(pages: 8, drawn: 2, waiting: 6, isWorking: true)))
        watch.hear(.joined(revision: 1))
        watch.hear(change(2, .picture(.cover, .drawing)))
        XCTAssertEqual(words(watch), "Drawing page 3 of 8")
        watch.hear(change(3, .picture(.cover, .drawn)))
        XCTAssertEqual(words(watch), "Drawing page 3 of 8")
        watch.hear(change(4, .picture(.page("p3"), .drawn)))
        XCTAssertEqual(words(watch), "Drawing page 4 of 8")
    }

    func testOnlyDrawingIsFoundInAComic() throws {
        XCTAssertNil(RunWatch(foundIn: try comic(pages: 8, drawn: 2, waiting: 6)), "Nobody works on it.")
        XCTAssertNil(RunWatch(foundIn: try comic(pages: 8, drawn: 2, isWorking: true)), "It is planned, not drawn.")
        XCTAssertNil(RunWatch(foundIn: try comic(pages: 8, drawn: 2, waiting: 6, needsYou: true, isWorking: true)))
        var set = try comic(pages: 8, drawn: 2, waiting: 6, isWorking: true)
        set.set = try JSONDecoder().decode(ComicSet.self, from: Data(#"{"kind":"series","count":3}"#.utf8))
        XCTAssertNil(RunWatch(foundIn: set))
        XCTAssertNil(RunWatch(foundIn: MyComic(id: comicID.uuidString, name: "A", updatedAt: Date(), isWorking: true)),
                     "Without a stage there is no saying what is being done.")
    }

    func testTheStreamNamesTheRunThatWasFound() throws {
        var watch = try XCTUnwrap(RunWatch(foundIn: comic(pages: 8, drawn: 5, waiting: 3, isWorking: true)))
        watch.hear(.joined(revision: 1))
        watch.hear(change(2, .picture(.page("p6"), .drawing)))
        let all = (1...8).map { RunPicture.page("p\($0)") }
        watch.hear(change(3, .pictureRun(id: "card-1", pictures: all)))
        XCTAssertEqual(watch.run.runID, "card-1")
        XCTAssertEqual(words(watch), "Drawing page 6 of 8", "The same run, no further back.")
        XCTAssertFalse(watch.isToldOf)
        watch.hear(run("card-1", done: 6, of: 8))
        XCTAssertEqual(words(watch), "Drawing page 7 of 8")
        XCTAssertTrue(watch.isToldOf, "The studio tells of it now.")

        // One that begins while the app listens is another.
        var next = try XCTUnwrap(RunWatch(foundIn: comic(pages: 8, drawn: 7, waiting: 1, isWorking: true)))
        next.hear(change(2, .picture(.page("p8"), .drawn)))
        next.hear(change(3, .picture(.page("p1"), .queued), .picture(.page("p2"), .queued)))
        next.hear(change(4, .pictureRun(id: "card-2", pictures: [.page("p1"), .page("p2")])))
        XCTAssertEqual(words(next), "Drawing page 1 of 2")
        XCTAssertTrue(next.isToldOf)
    }

    func testWorkThatNobodyHeardOfHasNoEnd() throws {
        let found = try XCTUnwrap(RunWatch(foundIn: comic(pages: 8, drawn: 6, waiting: 2, isWorking: true)))
        var joined = found
        joined.hear(.joined(revision: 1))
        XCTAssertFalse(joined.hasNews(in: nil))
        XCTAssertFalse(joined.hasNews(in: try comic(pages: 8, drawn: 6, failed: 2)), "The list was old.")
        XCTAssertTrue(joined.hasNews(in: try comic(pages: 8, drawn: 8)))
        XCTAssertTrue(joined.hasNews(in: try comic(pages: 8, drawn: 6, needsYou: true)))
        var heard = found
        heard.hear(change(2, .picture(.page("p7"), .failed)))
        XCTAssertTrue(heard.hasNews(in: nil))
        XCTAssertTrue(RunWatch(run(done: 2, of: 8)).hasNews(in: nil), "The studio saw its own run.")
    }

    func testAFoundDrawingOutlastsAVisitToTheStudio() throws {
        let found = try XCTUnwrap(RunWatch(foundIn: comic(pages: 8, drawn: 2, waiting: 6, isWorking: true)))
        var visit = StudioVisit(after: found)
        XCTAssertEqual(visit.goesOn, found, "Closed before it had read the comic, the studio has said nothing of it.")
        visit.hear(StudioRun(comicID: UUID(), runID: "card-9", kind: .pages, phase: .started, done: 0, total: 4,
                             needsYou: false))
        XCTAssertEqual(visit.goesOn, found, "That was another comic.")
        XCTAssertFalse(visit.hasTold(of: comicID))
        var told = visit
        told.hear(run(done: 8, of: 8, phase: .settled))
        XCTAssertTrue(told.hasTold(of: comicID))
        XCTAssertNil(told.goesOn, "It ended in front of the person.")
        visit.forget(UUID())
        XCTAssertEqual(visit.goesOn, found)
        visit.forget(comicID)
        XCTAssertNil(visit.goesOn, "A deleted comic is not gone back to.")
        XCTAssertNil(StudioVisit(after: RunWatch(run(done: 2, of: 8))).goesOn, "The studio goes on with its own runs.")
        XCTAssertNil(StudioVisit().goesOn)
    }

    func testADrawingFoundDuringAVisitGoesOnAfterIt() throws {
        func drawing(_ id: UUID, drawn: Int) throws -> RunWatch {
            let stage = try comic(pages: 8, drawn: drawn, waiting: 8 - drawn, isWorking: true).stage
            return try XCTUnwrap(RunWatch(foundIn: MyComic(id: id.uuidString.lowercased(), name: "Night Market",
                                                           updatedAt: Date(), stage: stage, isWorking: true)))
        }
        func told(_ id: UUID) -> StudioRun {
            StudioRun(comicID: id, runID: "card-9", kind: .pages, phase: .settled, done: 8, total: 8, needsYou: false)
        }
        let (first, second, before) = (UUID(), UUID(), UUID())
        var visit = StudioVisit()
        visit.find([try drawing(first, drawn: 2), try drawing(second, drawn: 1)])
        XCTAssertEqual(visit.goesOn, try drawing(first, drawn: 2))
        var saw = visit
        saw.hear(told(first))
        XCTAssertEqual(saw.goesOn, try drawing(second, drawn: 1), "The first one ended in front of the person.")
        var deleted = visit
        deleted.forget(first)
        XCTAssertEqual(deleted.goesOn, try drawing(second, drawn: 1))
        visit.find([try drawing(first, drawn: 5)])
        XCTAssertEqual(visit.goesOn, try drawing(first, drawn: 5), "The newest list counts.")
        visit.find([])
        XCTAssertNil(visit.goesOn, "Nothing is being drawn any more.")

        var followed = StudioVisit(after: try drawing(before, drawn: 3))
        followed.find([try drawing(first, drawn: 2)])
        XCTAssertEqual(followed.goesOn, try drawing(before, drawn: 3), "Its end is still to be told.")
        followed.hear(told(before))
        XCTAssertEqual(followed.goesOn, try drawing(first, drawn: 2))
    }

    func testADrawingFoundAWhileAgoHasNoCount() throws {
        var found = try XCTUnwrap(RunWatch(foundIn: comic(pages: 8, drawn: 2, waiting: 6, isWorking: true)))
        XCTAssertEqual(words(found), "Drawing page 3 of 8")
        found.stopListening()
        XCTAssertEqual(words(found), "Drawing…")
        found.hear(.joined(revision: 4))
        XCTAssertTrue(found.hasLostCount, "My comics is asked again.")
        found.read(try comic(pages: 8, drawn: 6, waiting: 2, isWorking: true))
        XCTAssertEqual(words(found), "Drawing page 7 of 8")
    }

    func testThePartOfTheWorkThatIsDone() throws {
        func part(_ watch: RunWatch) -> Double? { RunLine.working(watch, title: nil).part }
        XCTAssertEqual(part(RunWatch(run(done: 2, of: 8))), 0.25)
        XCTAssertEqual(part(RunWatch(run(done: 12, of: 8))), 1, "Never more than all of it.")
        XCTAssertEqual(part(RunWatch(run("table_read:en", .tableRead, done: 30, of: 120))), 0.25)
        XCTAssertNil(part(RunWatch(run(done: 2, of: 8), isCurrent: false)), "No count, no part.")
        XCTAssertNil(part(RunWatch(run(kind: .cover, done: 0, of: 1))))
        XCTAssertNil(part(RunWatch(run("t", .translate, done: 40, of: 120))))
        XCTAssertNil(RunLine.ended(RunWatch(run(done: 8, of: 8)), comic: nil, title: nil).part)
    }

    // MARK: Table read and translation

    func testATableReadCountsItsLines() {
        var watch = RunWatch(run("table_read:en", .tableRead, done: 30, of: 120))
        XCTAssertEqual(words(watch), "Recording the table read — 30 of 120 lines")
        XCTAssertEqual(RunLine.working(watch, title: "Night Market").shortWords, "Recording the table read")
        XCTAssertEqual(RunLine.working(watch, title: "Night Market").spoken,
                       "Night Market, recording the table read, 30 of 120 lines")
        watch.hear(.joined(revision: 1))
        watch.hear(change(2, .recording(language: "en", done: 116, total: 120)))
        XCTAssertEqual(words(watch), "Recording the table read — 116 of 120 lines")
        XCTAssertEqual(ended(watch, nil), "Recording finished")
        var all = watch
        all.hear(change(3, .recordingEnded(language: "en", added: 4)))
        XCTAssertEqual(ended(all, nil), "Table read recorded")
        watch.hear(change(3, .recordingEnded(language: "en", added: 1)))
        XCTAssertEqual(ended(watch, nil), "117 of 120 lines recorded")
    }

    func testPicturesComeBeforeARecording() {
        var watch = RunWatch(run(done: 1, of: 2))
        watch.hear(.joined(revision: 1))
        watch.hear(change(2, .recording(language: "en", done: 4, total: 20)))
        XCTAssertEqual(words(watch), "Drawing page 2 of 2")
        watch.hear(change(3, .picture(.page("p2"), .drawn)))
        watch.hear(change(4, .recording(language: "en", done: 8, total: 20)))
        XCTAssertEqual(words(watch), "Recording the table read — 8 of 20 lines")
    }

    func testATranslationHasNoCountOfItsOwn() {
        let watch = RunWatch(run("translate:1", .translate, done: 40, of: 120))
        XCTAssertEqual(words(watch), "Translating…")
        XCTAssertEqual(RunLine.working(watch, title: nil).spoken, "Your comic, translating")
        XCTAssertEqual(ended(watch, nil), "Translation finished")
    }

    // MARK: Words

    func testWhatVoiceOverSays() throws {
        let watch = RunWatch(run(done: 2, of: 8))
        XCTAssertEqual(RunLine.working(watch, title: "Night Market").spoken, "Night Market, drawing page 3 of 8")
        let line = RunLine.ended(watch, comic: try comic(pages: 8, drawn: 8), title: "Night Market")
        XCTAssertEqual(line.spoken, "Night Market, 8 pages drawn")
        XCTAssertEqual(line.standing, .settled)
        let waits = RunLine.ended(watch, comic: try comic(pages: 8, drawn: 8, needsYou: true), title: "Night Market")
        XCTAssertEqual(waits.words, "Next: watch the pages draw", "The card's own words for its next step.")
        XCTAssertEqual(waits.shortWords, "Your comic needs you")
        XCTAssertEqual(waits.spoken, "Night Market needs you")
        XCTAssertEqual(waits.standing, .needsYou)
        XCTAssertEqual(RunLine.ended(RunWatch(run(done: 2, of: 8, needsYou: true)), comic: nil, title: nil).spoken,
                       "Your comic needs you", "Without My comics the studio's own word stands.")
        XCTAssertEqual(RunLine.ended(RunWatch(run(done: 2, of: 8, needsYou: true)), comic: nil, title: "Night Market").words,
                       "Your comic needs you", "And no step is known.")
        let unread = MyComic(id: comicID.uuidString.lowercased(), name: "Night Market", updatedAt: Date(), needsYou: true)
        XCTAssertEqual(RunLine.ended(watch, comic: unread, title: "Night Market").words, "Your comic needs you")
        let asked = MyComic(id: comicID.uuidString.lowercased(), name: "Night Market", updatedAt: Date(), needsYou: true,
                            attention: .approval)
        XCTAssertEqual(RunLine.ended(watch, comic: asked, title: "Night Market").words, "Next: review the estimate")
        XCTAssertEqual(RunLine.ended(RunWatch(run(done: 2, of: 8, needsYou: true)),
                                     comic: try comic(pages: 8, drawn: 8), title: nil).standing, .settled)
    }

    func testAWaitingLineSaysWhatItsCardSaysNow() throws {
        func waiting(for attention: ComicAttention?, needsYou: Bool = true) -> MyComic {
            MyComic(id: comicID.uuidString.lowercased(), name: "Night Market", updatedAt: Date(), needsYou: needsYou,
                    attention: attention)
        }
        let line = RunLine.ended(RunWatch(run(done: 8, of: 8)), comic: waiting(for: .approval), title: "Night Market")
        XCTAssertEqual(line.current(for: waiting(for: .approval)), line)
        let later = line.current(for: waiting(for: .question))
        XCTAssertEqual(later.words, "Next: answer the Director", "The estimate was seen to on the web.")
        XCTAssertEqual(later.spoken, "Night Market needs you")
        XCTAssertEqual(line.current(for: waiting(for: nil)).words, "Your comic needs you")
        XCTAssertEqual(line.current(for: nil), line)
        XCTAssertEqual(line.current(for: waiting(for: nil, needsYou: false)), line, "It leaves as it was.")
        let drawn = RunLine.ended(RunWatch(run(done: 8, of: 8)), comic: try comic(pages: 8, drawn: 8), title: nil)
        XCTAssertEqual(drawn.current(for: waiting(for: .question)), drawn, "It says what was done.")
    }

    func testWhereTheLineLeads() throws {
        let id = comicID.uuidString.lowercased()
        let comic = try comic(pages: 8, drawn: 2, needsYou: true)
        let pages = RunLine.working(RunWatch(run(done: 2, of: 8)), title: nil)
        XCTAssertEqual(pages.path(studioIsAt: nil, comic: comic), StudioPath.comic(comicID, task: .pages).string)
        XCTAssertEqual(pages.path(studioIsAt: .home, comic: comic), StudioPath.comic(comicID, task: .pages).string)
        XCTAssertEqual(pages.path(studioIsAt: .comic(comicID, task: .cast), comic: comic),
                       StudioPath.comic(comicID).string, "The studio stays as it was left.")
        let translation = RunLine.working(RunWatch(run("t", .translate, done: 0, of: 9)), title: nil)
        XCTAssertEqual(translation.path(studioIsAt: nil, comic: nil), StudioPath.comic(comicID, task: .languages).string)
        let reading = RunLine.working(RunWatch(run("table_read:en", .tableRead, done: 0, of: 9)), title: nil)
        XCTAssertEqual(reading.path(studioIsAt: nil, comic: nil), StudioPath.comic(comicID).string)
        let waits = RunLine.ended(RunWatch(run(done: 2, of: 8)), comic: comic, title: nil)
        XCTAssertEqual(waits.path(studioIsAt: nil, comic: comic), comic.studioPath(on: comic.nextStep?.task))
        XCTAssertTrue(waits.path(studioIsAt: nil, comic: comic).contains(id))
    }

    // MARK: Told over the reader

    private typealias Moment = RunNoticeTiming.Moment
    private let atRest = Moment(isInSight: true)

    private func end(needsYou: Bool = false) throws -> RunLine {
        RunLine.ended(RunWatch(run(done: 8, of: 8)), comic: try comic(pages: 8, drawn: 8, needsYou: needsYou),
                      title: "Night Market")
    }

    func testAnEndShowsOverTheReaderForTenSecondsAndOnce() throws {
        let drawn = try end()
        var notice = RunNoticeTiming()
        XCTAssertEqual(notice.pass(0, line: nil, at: atRest), [])
        XCTAssertNil(notice.shown)
        let working = RunLine.working(RunWatch(run(done: 2, of: 8)), title: "Night Market")
        XCTAssertEqual(notice.pass(0, line: working, at: atRest), [])
        XCTAssertNil(notice.shown, "Work that goes on is no news.")

        XCTAssertEqual(notice.pass(1, line: drawn, at: atRest), [.announce(drawn)])
        XCTAssertEqual(notice.shown, drawn)
        XCTAssertEqual(notice.pass(9, line: drawn, at: atRest), [], "Said once.")
        XCTAssertEqual(notice.shown, drawn)
        XCTAssertEqual(notice.pass(1, line: drawn, at: atRest), [.seen(drawn)])
        XCTAssertNil(notice.shown)
        // The next end is news again, also when it reads the same.
        XCTAssertEqual(notice.pass(1, line: nil, at: atRest), [])
        XCTAssertEqual(notice.pass(1, line: drawn, at: atRest), [.announce(drawn)])
    }

    func testAnEndWaitsForAMomentAtRest() throws {
        let drawn = try end()
        var notice = RunNoticeTiming()
        for moment in [Moment(isInSight: false), Moment(isInSight: true, isZoomed: true),
                       Moment(isInSight: true, isMoving: true)] {
            XCTAssertEqual(notice.pass(60, line: drawn, at: moment), [])
            XCTAssertNil(notice.shown)
        }
        XCTAssertEqual(notice.pass(1, line: drawn, at: atRest), [.announce(drawn)])
        XCTAssertEqual(notice.pass(6, line: drawn, at: Moment(isInSight: true, isMoving: true)), [])
        XCTAssertEqual(notice.shown, drawn, "It stays while pages turn.")

        // Under a sheet, and while the page is closer, it steps aside and its time stands still.
        XCTAssertEqual(notice.pass(1, line: drawn, at: Moment(isInSight: true, isZoomed: true)), [])
        XCTAssertNil(notice.shown)
        XCTAssertEqual(notice.pass(60, line: drawn, at: Moment(isInSight: false)), [])
        XCTAssertNil(notice.shown)
        XCTAssertEqual(notice.pass(60, line: drawn, at: atRest), [], "Not said again.")
        XCTAssertEqual(notice.shown, drawn)
        XCTAssertEqual(notice.pass(2, line: drawn, at: atRest), [])
        XCTAssertEqual(notice.pass(1, line: drawn, at: atRest), [.seen(drawn)])
    }

    func testAComicThatNeedsThePersonStaysUntilItIsClosed() throws {
        let waits = try end(needsYou: true)
        var notice = RunNoticeTiming()
        XCTAssertEqual(notice.pass(1, line: waits, at: atRest), [.announce(waits)])
        XCTAssertEqual(notice.pass(600, line: waits, at: atRest), [])
        XCTAssertEqual(notice.shown, waits)
        // Closed, there is nothing left to tell here.
        XCTAssertEqual(notice.pass(1, line: nil, at: atRest), [])
        XCTAssertNil(notice.shown)
    }

    func testWithVoiceOverItWaitsForQuietAndStaysUntilClosed() throws {
        let drawn = try end()
        var notice = RunNoticeTiming()
        let reading = Moment(isInSight: true, isReadAloud: true, staysUntilClosed: true)
        XCTAssertEqual(notice.pass(1, line: drawn, at: reading), [], "Read to me is not talked over.")
        XCTAssertEqual(notice.shown, drawn)
        XCTAssertEqual(notice.pass(30, line: drawn, at: reading), [])
        let quiet = Moment(isInSight: true, staysUntilClosed: true)
        XCTAssertEqual(notice.pass(1, line: drawn, at: quiet), [.announce(drawn)])
        XCTAssertEqual(notice.pass(600, line: drawn, at: quiet), [])
        XCTAssertEqual(notice.shown, drawn)
    }

    // MARK: Asking again

    func testTwoFailedTriesAreTheEnd() {
        var tries = RunAttachTries()
        XCTAssertEqual(tries.next(after: .failed(.transient(retryAfter: nil)), openFor: 1), .attach(after: 3))
        XCTAssertEqual(tries.next(after: .failed(.transient(retryAfter: nil)), openFor: 1), .leave)
        tries = RunAttachTries()
        XCTAssertEqual(tries.next(after: .failed(.definite(status: 404, code: nil)), openFor: 0), .leave)
        tries = RunAttachTries()
        XCTAssertEqual(tries.next(after: .failed(.transient(retryAfter: 9)), openFor: 1), .attach(after: 9))
        tries = RunAttachTries()
        XCTAssertEqual(tries.next(after: .failed(.transient(retryAfter: 900)), openFor: 1), .attach(after: 15))
    }

    func testAGoodStreamThatIsCutGetsTwoTriesOfItsOwn() {
        var tries = RunAttachTries()
        for _ in 0..<3 {
            XCTAssertEqual(tries.next(after: .failed(.transient(retryAfter: nil)), openFor: 600), .attach(after: 1))
        }
        XCTAssertEqual(tries.next(after: .failed(.cancelled), openFor: 2), .attach(after: 3))
        XCTAssertEqual(tries.next(after: .failed(.transient(retryAfter: nil)), openFor: 2), .leave)
    }

    func testTheServersOwnEnd() {
        var tries = RunAttachTries()
        XCTAssertEqual(tries.next(after: .server(.settled), openFor: 0), .settle)
        XCTAssertEqual(tries.next(after: .server(.goesOn), openFor: 1_800), .attach(after: 0))
        XCTAssertEqual(tries.next(after: .server(.goesOn), openFor: 0), .attach(after: 3))
        XCTAssertEqual(tries.next(after: .server(.goesOn), openFor: 0), .leave, "Never round in circles.")
    }
}
