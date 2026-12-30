import XCTest
@testable import ComicKit

/// The words in the studio's place while it opens, and when its page takes over.
final class StudioWaitTests: XCTestCase {
    func testAComicWaitsUnderItsOwnNameAndLine() {
        let comic = MyComic(id: "a", name: "Night Market", updatedAt: Date(), pages: 4, drawn: 2)
        let wait = StudioWait.comic(title: comic.title, standing: comic.standing)
        XCTAssertEqual(wait.title, "Night Market")
        XCTAssertEqual(wait.standing, "Open to see, 2 of 4 pages drawn")
        XCTAssertEqual(wait.announcement, "Opening Night Market")
        XCTAssertEqual(wait.line(at: .long), "Still opening. Your comic is as you left it.")
    }

    func testAComicBeingWorkedOnWaitsWithoutTheListsCount() throws {
        let stage = try JSONDecoder().decode(ComicStage.self, from: Data("""
        {"v":1,"stage":"draw","done":["story","style","plan"],"pages":8,"planned":8,"drawn":2,"current":2,"outOfDate":0,
         "drawing":6,"redrawing":0,"withheld":0,"failed":0,"looks":0,"paused":false,"next":"watch_drawing"}
        """.utf8))
        var comic = MyComic(id: "a", name: "Night Market", updatedAt: Date(), stage: stage, isWorking: true)
        XCTAssertEqual(StudioWait(comic), .comic(title: "Night Market", standing: "Drawing"),
                       "The card has counted on since the list was read.")
        comic.isWorking = false
        XCTAssertEqual(StudioWait(comic), .comic(title: "Night Market", standing: "Drawing, 2 of 8 pages drawn"))
    }

    func testWithoutAComicItSaysWhatWasAskedFor() {
        XCTAssertEqual(StudioWait.newComic.title, "New comic")
        XCTAssertEqual(StudioWait.newComic.announcement, "Opening a new comic")
        XCTAssertEqual(StudioWait.studio.title, "The studio")
        XCTAssertEqual(StudioWait.studio.announcement, "Opening the studio")
        for wait in [StudioWait.newComic, .studio] {
            XCTAssertNil(wait.standing)
            XCTAssertEqual(wait.line(at: .long), "Still opening.")
        }
    }

    func testAWaitSaysMoreTheLongerItTakes() {
        XCTAssertEqual(StudioWait.Stage.allCases.map(\.startsAfter), [0, 8, 20])
        XCTAssertEqual(StudioWait.Stage.allCases.map(\.offersTryAgain), [false, false, true])
        for wait in [StudioWait.comic(title: "Night Market", standing: "Drawing"), .newComic, .studio] {
            XCTAssertEqual(wait.line(at: .opening), "Opening…")
            XCTAssertEqual(wait.line(at: .slow), "This is taking longer than usual. Check your connection.")
        }
    }

    func testThePageTakesOverWithItsHeaderOrALittleAfterItLoaded() {
        var reveal = StudioReveal(waitsForHeader: true)
        XCTAssertEqual(reveal.onHeader, .stay, "Nothing has taken over yet.")
        reveal.pageAsked()
        reveal.pageTookOver()
        XCTAssertEqual(reveal.onHeader, .show)
        XCTAssertEqual(reveal.onLoaded, .showAfter(1.5))
    }

    func testThePageThatWasThereDoesNotSpeakForTheNextOne() {
        var reveal = StudioReveal(waitsForHeader: true)
        reveal.pageTookOver()
        reveal.pageAsked()
        XCTAssertEqual(reveal.onHeader, .stay, "The last comic's header is not the next one's.")
        XCTAssertEqual(reveal.onStopped, .stay)
        reveal.pageTookOver()
        XCTAssertEqual(reveal.onStopped, .show, "Half a page is better than a wait that never ends.")
        XCTAssertEqual(reveal.onHeader, .show)
    }

    func testAPublishedPageShowsAsSoonAsItHasLoaded() {
        var reveal = StudioReveal(waitsForHeader: false)
        reveal.pageAsked()
        reveal.pageTookOver()
        XCTAssertEqual(reveal.onHeader, .stay)
        XCTAssertEqual(reveal.onLoaded, .show)
    }
}
