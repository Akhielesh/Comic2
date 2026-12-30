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
        readNightMarket(in: app)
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

        turnToTheEnd(of: app)
        XCTAssertTrue(app.buttons["reader.end.onward"].waitToExist(timeout: Self.wait), "The studio is the way on.")
        XCTAssertTrue(app.buttons["reader.end.readAgain"].exists)
        XCTAssertFalse(app.buttons["reader.end.library"].exists)
        attachDesignScreenshot(app, named: "own-reader-end")
        let close = app.buttons["sharedLink.close"]
        XCTAssertTrue(waitUntil(close, isHittable: true))
        close.tap()
        waitForDismissal(of: close)
        XCTAssertTrue(waitUntil(app.myComicRead(AccountScenario.marketID), isHittable: true),
                      "Closing leads back to the card.")
    }

    /// The last page says what comes next, as the comic's card does, and one tap goes there.
    @MainActor
    func testTheEndOfTheirOwnComicLeadsToItsNextStep() throws {
        continueAfterFailure = false
        let environment = [
            "COMIC_UI_TEST_SCENARIO": try AccountScenario.json(AccountScenario.comics
                                                               + AccountScenario.marketPages(magentaPicture())),
            AccountScenario.accountKey: "signedIn", "COMIC_UI_TEST_ON_DEVICE": "[]",
            "COMIC_UI_TEST_STUDIO_PAGE": RunScript.quietPage
        ]
        let app = launchApp(environment: environment)
        readNightMarket(in: app)
        turnToTheEnd(of: app)
        let onward = app.buttons["reader.end.onward"], again = app.buttons["reader.end.readAgain"]
        XCTAssertTrue(onward.waitToExist(timeout: Self.wait))
        XCTAssertEqual(onward.label, "Next: review the estimate", "The words of the card in My comics.")
        XCTAssertLessThan(onward.frame.maxY, again.frame.minY, "The way on comes first.")
        try auditControls(["reader.end.onward", "reader.end.readAgain"], of: app)

        XCTAssertTrue(waitUntil(onward, isHittable: true))
        onward.tap()
        // It is the app's first web page: a busy Mac can take half a minute to start the process for one.
        let studio = app.webViews.staticTexts.matching(NSPredicate(
            format: "label BEGINSWITH %@ AND label CONTAINS %@", "The studio is at",
            "id=" + AccountScenario.marketID + "&task=conversation"
        )).first
        XCTAssertTrue(studio.waitToExist(timeout: 90), "It opens the studio at that step.\n" + app.debugDescription)
        waitForDismissal(of: onward)
        closeStudio(app)
        XCTAssertTrue(waitUntil(app.myComicRead(AccountScenario.marketID), isHittable: true),
                      "The studio took the reader's place, so closing it leads back to the card.")

        // At the largest text size, in the dark, the card is one column.
        let large = launchApp(environment: environment.inTheDark, arguments: UITestLaunch.largestTextArguments)
        readNightMarket(in: large)
        // At this size the words open with the comic, under the page.
        let done = large.buttons["reader.transcript.done"]
        XCTAssertTrue(waitUntil(done, isHittable: true, timeout: 30))
        done.tap()
        waitForDismissal(of: done)
        turnToTheEnd(of: large)
        let largeOnward = large.buttons["reader.end.onward"]
        comeDown(to: largeOnward, in: large)
        XCTAssertGreaterThan(largeOnward.frame.height, 60, "The words grow.")
        XCTAssertGreaterThanOrEqual(largeOnward.frame.minX, 0)
        XCTAssertLessThanOrEqual(largeOnward.frame.maxX, large.frame.maxX, "They stay inside the screen at AX5.")
        attachDesignScreenshot(large, named: "own-reader-end-largest-dark")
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

        let next = app.buttons["reader.nextPage"], onward = app.buttons["reader.end.onward"]
        XCTAssertTrue(waitUntil(next, isHittable: true))
        next.tap()
        XCTAssertTrue(onward.waitToExist(timeout: Self.wait))
        XCTAssertEqual(onward.label, "Back to the studio", "It lies under the reader.")
        XCTAssertTrue(waitUntil(onward, isHittable: true))
        onward.tap()
        waitForDismissal(of: onward)
        XCTAssertTrue(waitUntil(app.buttons["workspace.close"], isHittable: true))

        XCTAssertTrue(waitUntil(read, isHittable: true))
        read.tap()
        XCTAssertTrue(app.buttons["Page 2"].waitToExist(timeout: 30))
        let close = app.buttons["sharedLink.close"]
        XCTAssertTrue(waitUntil(close, isHittable: true))
        close.tap()
        waitForDismissal(of: close)
        XCTAssertTrue(waitUntil(app.buttons["workspace.close"], isHittable: true))
        XCTAssertTrue(app.webViews.staticTexts["Reader: success"].waitToExist(timeout: Self.wait),
                      "The Studio is as it was, and has heard that the app read it.")
    }

    // MARK: Steps

    @MainActor
    private func readNightMarket(in app: XCUIApplication) {
        let myComics = app.tab("My comics")
        XCTAssertTrue(myComics.waitToExist(timeout: Self.wait))
        show(myComics)
        let read = app.myComicRead(AccountScenario.marketID)
        XCTAssertTrue(read.waitToExist(timeout: Self.wait))
        // At the largest text the button is further down. It has to be clear of the tab bar.
        for _ in 0..<8 {
            if read.frame.maxY < app.frame.height * 0.8 { break }
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.6))
                .press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.35)),
                       withVelocity: .slow, thenHoldForDuration: 0.2)
        }
        XCTAssertTrue(waitUntil(read, isHittable: true))
        read.tap()
        XCTAssertTrue(app.buttons["Page 1"].waitToExist(timeout: 30))
    }

    /// Past the two pages there are.
    @MainActor
    private func turnToTheEnd(of app: XCUIApplication) {
        let next = app.buttons["reader.nextPage"]
        for page in 1...2 {
            XCTAssertTrue(app.buttons["Page \(page)"].waitToExist(timeout: Self.wait))
            XCTAssertTrue(waitUntil(next, isHittable: true))
            next.tap()
        }
        XCTAssertTrue(app.staticTexts["2 of 4 pages are drawn"].waitToExist(timeout: Self.wait))
    }
}
