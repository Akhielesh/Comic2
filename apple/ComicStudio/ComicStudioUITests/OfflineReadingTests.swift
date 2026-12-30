import XCTest

/// A comic that was read stays readable without a connection, also the pages nobody turned to, from its link and from the
/// Library, whose first shelf it is on then, until the server says that it is gone. Each launch goes on with the copies
/// of the one before it (COMIC_UI_TEST_OFFLINE_COPIES), and COMIC_UI_TEST_NETWORK `none` has no connection; both are Debug
/// simulator seams. The comic is the Seventh Parrot fixture, or an invented one of nine pages (`SeriesScript`).
final class OfflineReadingTests: XCTestCase {
    private let link = "https://comics.dreamstreamstudio.ai/c/DSOriginalBird001?p=2&lang=en"
    private let title = "The Weaver and the Seventh Parrot"

    @MainActor
    func testAComicThatWasReadOpensWithoutAConnectionUntilItIsWithdrawn() throws {
        continueAfterFailure = false
        let bundle = Bundle(for: OfflineReadingTests.self)
        let book = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "json"))
        let page = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "webp"))

        var app = open([
            "COMIC_UI_TEST_OFFLINE_COPIES": "fresh",
            "COMIC_UI_TEST_PUBLICATION": try String(contentsOf: book, encoding: .utf8),
            "COMIC_UI_TEST_ARTWORK": try Data(contentsOf: page).base64EncodedString()
        ])
        assertReaderTitle(title, in: app, timeout: 15)
        XCTAssertTrue(artwork(in: app).waitToExist(timeout: 15))
        // Turned to the end, the page before it has long been written down.
        app.buttons["reader.nextPage"].tap()
        let end = app.descendants(matching: .any).matching(identifier: "reader.end").first
        XCTAssertTrue(end.waitToExist(timeout: 15))
        quitApp(app)

        app = open(["COMIC_UI_TEST_OFFLINE_COPIES": "keep", "COMIC_UI_TEST_NETWORK": "none"])
        assertReaderTitle(title, in: app, timeout: 15)
        XCTAssertTrue(artwork(in: app).waitToExist(timeout: 15), "The page that was read is there offline.")
        attachDesignScreenshot(app, named: "offline-reader")
        quitApp(app)

        app = launchApp(environment: [
            "COMIC_UI_TEST_OFFLINE_COPIES": "keep", "COMIC_UI_TEST_NETWORK": "none",
            "COMIC_UI_TEST_SCENARIO": try libraryScenario()
        ])
        let kept = app.staticTexts["Kept offline"], originals = app.staticTexts["Studio Originals"]
        XCTAssertTrue(kept.waitToExist(timeout: 15), "What can be read now has a shelf of its own.")
        XCTAssertTrue(originals.waitToExist(timeout: 15))
        XCTAssertLessThan(kept.frame.minY, originals.frame.minY, "It is the first shelf.")
        let cover = app.buttons.matching(identifier: "library.comic.DSOriginalBird001").first
        XCTAssertTrue(waitUntil(cover, isHittable: true))
        attachDesignScreenshot(app, named: "library-kept-offline")
        cover.tap()
        assertReaderTitle(title, in: app, timeout: 15)
        XCTAssertTrue(artwork(in: app).waitToExist(timeout: 15), "A cover there opens the reader.")
        quitApp(app)

        app = open(["COMIC_UI_TEST_OFFLINE_COPIES": "keep", "COMIC_UI_TEST_PUBLICATION": "gone"])
        XCTAssertTrue(app.staticTexts["This comic isn’t available any more."].waitToExist(timeout: 15))
        XCTAssertTrue(app.buttons["Go to the Library"].exists)
        XCTAssertFalse(app.buttons["Enter another link"].exists, "Nobody typed this one.")
        quitApp(app)

        app = open(["COMIC_UI_TEST_OFFLINE_COPIES": "keep", "COMIC_UI_TEST_NETWORK": "none"])
        XCTAssertTrue(app.buttons["Try again"].waitToExist(timeout: 15), "Its copy was removed with it.")
        XCTAssertTrue(app.staticTexts["You’re offline"].exists, "The reader says why it does not open.")
        XCTAssertFalse(artwork(in: app).exists)
    }

    /// Two pages turned are enough: the rest of the comic comes while it is open, past a page the server does not have.
    @MainActor
    func testTheRestOfAComicIsThereWithoutAConnectionAfterTwoPages() throws {
        continueAfterFailure = false
        let page = try XCTUnwrap(Bundle(for: OfflineReadingTests.self).url(forResource: "OriginalParrotPage",
                                                                           withExtension: "webp"))
        let comic = SeriesScript.first
        var environment = try SeriesScript.environment(opening: comic,
                                                       answers: [comic: [SeriesScript.longIssue(pages: 9)]])
        environment["COMIC_UI_TEST_OFFLINE_COPIES"] = "fresh"
        environment["COMIC_UI_TEST_ARTWORK"] = try Data(contentsOf: page).base64EncodedString()
        environment["COMIC_UI_TEST_ARTWORK_FAILS"] = "page-000000000006:999"
        var app = launchApp(environment: environment)
        let next = app.buttons["reader.nextPage"]
        XCTAssertTrue(next.waitToExist(timeout: 30))
        for number in 2...3 {
            XCTAssertTrue(waitUntil(next, isHittable: true))
            next.tap()
            XCTAssertTrue(app.buttons["Page \(number)"].waitToExist(timeout: 15))
        }

        // Keep offline asks for what is missing: in the end the one page that cannot be had, which is one file's size.
        let more = app.buttons["reader.more"], question = app.alerts.first
        let onePage = question.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "69 KB to download.")).first
        var hasTheRest = false
        for _ in 0..<6 where !hasTheRest {
            XCTAssertTrue(waitUntil(more, isHittable: true))
            more.tap()
            let keep = app.comicMenuItem("comic.offline", named: "Keep offline")
            XCTAssertTrue(keep.waitToExist(timeout: 15))
            keep.tap()
            XCTAssertTrue(question.waitToExist(timeout: 30))
            hasTheRest = onePage.exists
            question.buttons["Cancel"].tap()
            waitForDismissal(of: question)
        }
        XCTAssertTrue(hasTheRest, "The other pages came by themselves.")
        quitApp(app)

        app = launchApp(environment: [
            "COMIC_UI_TEST_OFFLINE_COPIES": "keep", "COMIC_UI_TEST_NETWORK": "none",
            UITestLaunch.openURLKey: SeriesScript.link(comic) + "?p=9"
        ])
        let last = app.descendants(matching: .any).matching(identifier: "Page 9 artwork").first
        XCTAssertTrue(last.waitToExist(timeout: 30), "The last page was never on the screen.")
        attachDesignScreenshot(app, named: "offline-last-page")
        XCTAssertTrue(waitUntil(app.buttons["reader.more"], isHittable: true))
        app.buttons["reader.more"].tap()
        XCTAssertTrue(app.comicMenuItem("comic.offline", named: "Keep offline").waitToExist(timeout: 15))
        XCTAssertFalse(app.buttons["Remove download"].exists, "Only what somebody asked for is kept offline.")
    }

    @MainActor
    private func open(_ environment: [String: String]) -> XCUIApplication {
        launchApp(environment: environment.merging([UITestLaunch.openURLKey: link]) { own, _ in own })
    }

    @MainActor
    private func artwork(in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: "Page 2 artwork").first
    }
}
