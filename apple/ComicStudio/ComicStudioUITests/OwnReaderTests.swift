import XCTest

/// The person's own comics in the app's reader (EXPERIENCE § 5.10).
final class OwnReaderTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testAComicOfTheirOwnIsReadHereAndLeadsNowhereElse() throws {
        continueAfterFailure = false
        let scenario = try AccountScenario.json(AccountScenario.comics + AccountScenario.marketPages(magentaPicture()))
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": scenario, AccountScenario.accountKey: "signedIn",
                                          "COMIC_UI_TEST_ON_DEVICE": "[]"])
        let myComics = app.tab("My comics")
        XCTAssertTrue(myComics.waitToExist(timeout: Self.wait))
        myComics.tap()
        let read = app.myComicRead(AccountScenario.marketID)
        XCTAssertTrue(read.waitToExist(timeout: Self.wait))
        XCTAssertTrue(waitUntil(read, isHittable: true))
        read.tap()

        XCTAssertTrue(app.buttons["Page 1"].waitToExist(timeout: 30))
        assertReaderTitle("Night Market", in: app)
        XCTAssertTrue(showsMagenta(app), "The page came through its own link.")
        attachDesignScreenshot(app, named: "own-reader-page")

        let more = app.buttons["reader.more"]
        XCTAssertTrue(waitUntil(more, isHittable: true))
        more.tap()
        let settings = app.buttons["Reader settings"]
        XCTAssertTrue(settings.waitToExist(timeout: Self.wait))
        for name in ["Share this page", "Keep offline", "Open in browser", "Report this comic"] {
            XCTAssertFalse(app.buttons[name].exists, "\(name) is for published comics.")
        }
        XCTAssertFalse(app.reportPictureItem.exists, "This server has not said that it takes reports about pictures.")
        settings.tap()
        let done = app.buttons["reader.settings.done"]
        XCTAssertTrue(done.waitToExist(timeout: Self.wait))
        XCTAssertTrue(waitUntil(done, isHittable: true))
        done.tap()
        waitForDismissal(of: done)

        let next = app.buttons["reader.nextPage"]
        XCTAssertTrue(waitUntil(next, isHittable: true))
        next.tap()
        XCTAssertTrue(app.buttons["Page 2"].waitToExist(timeout: Self.wait))
        next.tap()
        XCTAssertTrue(app.staticTexts["2 of 4 pages are drawn"].waitToExist(timeout: Self.wait))
        XCTAssertFalse(app.buttons["reader.end.library"].exists)
        attachDesignScreenshot(app, named: "own-reader-end")
        let close = app.buttons["reader.end.close"]
        XCTAssertTrue(waitUntil(close, isHittable: true))
        close.tap()
        waitForDismissal(of: close)
        XCTAssertTrue(waitUntil(read, isHittable: true), "Closing leads back to the card.")
    }

    @MainActor
    func testTheStudioOpensItsComicInTheReaderAndIsThereAgainAfterwards() throws {
        let scenario = try AccountScenario.json(AccountScenario.comics + AccountScenario.marketPages(magentaPicture()))
        let app = try launchStudioBridgePage(scenario: scenario)
        let read = app.webViews.buttons["Read full screen"]
        XCTAssertTrue(waitUntil(read, isHittable: true))
        read.tap()
        // The page says what the app answered: "cancelled" when the comic did not come in time.
        XCTAssertTrue(app.buttons["Page 2"].waitToExist(timeout: 30), "It opens at the page the Studio was at.\n"
            + app.debugDescription)
        assertReaderTitle("Night Market", in: app)

        let close = app.buttons["sharedLink.close"]
        XCTAssertTrue(waitUntil(close, isHittable: true))
        close.tap()
        waitForDismissal(of: close)
        XCTAssertTrue(waitUntil(app.buttons["workspace.close"], isHittable: true))
        XCTAssertTrue(app.webViews.staticTexts["Reader: success"].waitToExist(timeout: Self.wait),
                      "The Studio is as it was, and has heard that the app read it.")
    }
}
