import XCTest

/// Hiding a comic on this device, from its cover and from the End card, with Undo and the way back. The catalog is
/// LibraryOriginalsScenario.json.
final class HideComicTests: XCTestCase {
    private let parrot = "library.comic.DSOriginalBird001"

    @MainActor
    func testAComicHiddenFromItsCoverLeavesTheLibraryAndSearch() throws {
        continueAfterFailure = false
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try libraryScenario()])
        let library = app.tab("Library")
        XCTAssertTrue(library.waitToExist(timeout: 15))
        library.tap()

        hideParrot(in: app)
        let undo = app.buttons["hidden.undo"]
        XCTAssertTrue(undo.waitToExist(timeout: 15), "Undo is offered where the comic was.")
        undo.tap()
        XCTAssertTrue(app.buttons.matching(identifier: parrot).first.waitToExist(timeout: 15), "Undo brings it back.")

        hideParrot(in: app)
        waitForDismissal(of: app.buttons.matching(identifier: parrot).first)
        // Scrolling down shrinks the tab bar; back up, it has all its tabs again.
        app.swipeDown(velocity: .slow)
        app.tab("Search").tap()
        let field = app.searchFields.first
        XCTAssertTrue(field.waitToExist(timeout: 15))
        field.tapToType()
        field.typeText("parrot")
        XCTAssertTrue(app.buttons["search.clear"].waitToExist(timeout: 15), "Search leaves it out too.")
        XCTAssertFalse(app.buttons.matching(identifier: parrot).first.exists)
    }

    @MainActor
    func testTheEndCardHidesTheComicAndShowsItAgain() throws {
        continueAfterFailure = false
        let bundle = Bundle(for: HideComicTests.self)
        let metadata = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "json"))
        let image = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "webp"))
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try libraryScenario(),
            UITestLaunch.openURLKey: "https://comics.dreamstreamstudio.ai/c/DSOriginalBird001?p=2&lang=en",
            "COMIC_UI_TEST_PUBLICATION": try String(contentsOf: metadata, encoding: .utf8),
            "COMIC_UI_TEST_ARTWORK": try Data(contentsOf: image).base64EncodedString()
        ])
        let next = app.buttons["reader.nextPage"]
        XCTAssertTrue(next.waitToExist(timeout: 30))
        next.tap()

        // The next story comes above the buttons and moves them down, so it is there before anything is tapped.
        XCTAssertTrue(app.buttons["reader.end.next"].waitToExist(timeout: 15))
        let more = app.buttons["reader.end.more"]
        XCTAssertTrue(more.waitToExist(timeout: 15))
        if !more.isHittable { app.swipeUp(velocity: .slow) }
        more.tap()
        let hide = app.comicMenuItem("comic.hide", named: "Hide this comic")
        XCTAssertTrue(hide.waitToExist(timeout: 15))
        hide.tap()
        let undo = app.buttons["hidden.undo"]
        XCTAssertTrue(undo.waitToExist(timeout: 15))
        attachDesignScreenshot(app, named: "end-card-hidden")

        XCTAssertTrue(waitUntil(more, isHittable: true), "The comic stays open, and the note leaves its buttons free.")
        XCTAssertGreaterThan(undo.frame.minY, more.frame.midY, "The note stands under the card, over the bottom bar.")
        XCTAssertLessThanOrEqual(undo.frame.maxY, next.frame.minY)
        more.tap()
        let show = app.comicMenuItem("comic.showAgain", named: "Show this comic again")
        XCTAssertTrue(show.waitToExist(timeout: 15))
        show.tap()
        waitForDismissal(of: undo)
    }

    /// Opens the cover's menu with a long press and hides the comic.
    @MainActor
    private func hideParrot(in app: XCUIApplication) {
        let cover = app.buttons.matching(identifier: parrot).first
        XCTAssertTrue(cover.waitToExist(timeout: 15))
        // Its place comes first: asking whether something off the screen can be tapped can fail the test (see waitUntil).
        for _ in 0..<8 where cover.frame.midY > app.frame.maxY - 160 || !cover.isHittable {
            app.swipeUp(velocity: .slow)
        }
        cover.press(forDuration: 1.2)
        let hide = app.comicMenuItem("comic.hide", named: "Hide this comic")
        XCTAssertTrue(hide.waitToExist(timeout: 15))
        hide.tap()
    }
}
