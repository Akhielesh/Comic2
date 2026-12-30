import XCTest

/// The run accessory (EXPERIENCE § 2.5, § 4.6.22): the studio closes while pages are being drawn, and one line over the
/// tab bar goes on counting, leads back to the studio, and at the end says that the comic waits. After a launch My comics
/// finds the comic that is being drawn. The studio is a small page that says a run is under way, and the comic's stream
/// is scripted.
final class RunAccessoryTests: XCTestCase {
    @MainActor
    func testTheDrawingGoesOnInSight() throws {
        continueAfterFailure = false
        let app = try launchWithRuns(AccountScenario.comics, attaches: [
            RunScript.stream([RunScript.hello, RunScript.drawn("p3")], ending: "stay"),
            RunScript.stream([RunScript.hello, RunScript.done])
        ])
        let line = app.buttons["run.accessory"]
        // From its card: only a studio that is at the comic when it closes hands its count over.
        let myComics = app.tab("My comics")
        XCTAssertTrue(myComics.waitToExist(timeout: 15))
        show(myComics)
        let market = app.myComic(AccountScenario.marketID)
        XCTAssertTrue(market.waitToExist(timeout: 15))
        market.tap()
        waitForTheRun(in: app)
        XCTAssertFalse(line.exists, "Nothing over the studio.")
        closeStudio(app)

        XCTAssertTrue(line.waitToExist(timeout: 20), "The run goes on in sight.")
        // Two pages were drawn when the studio closed, and the stream has told of the third.
        XCTAssertTrue(comesTrue(within: 20) { line.label == "Night Market, drawing page 4 of 4" }, line.label)
        XCTAssertGreaterThanOrEqual(line.frame.height, 44)
        assertIsOverTheTabBar(line, in: app)
        XCTAssertTrue(waitUntil(market, isHittable: true), "The line covers no comic.")
        XCTAssertEqual(market.label, line.label + ". Needs you.", "The comic's card says the same.")
        attachDesignScreenshot(app, named: "run-accessory")

        line.tap()
        waitForTheRun(in: app)
        closeStudio(app)
        // The server says that nothing runs any more, and My comics that the comic waits for an answer.
        XCTAssertTrue(line.waitToExist(timeout: 20))
        XCTAssertTrue(comesTrue(within: 20) { line.label == "Night Market needs you" }, line.label)
        attachDesignScreenshot(app, named: "run-accessory-needs-you")

        line.tap()
        XCTAssertTrue(app.buttons["workspace.close"].waitToExist(timeout: 20), "The line leads back to the studio.")
        closeStudio(app)
        XCTAssertTrue(waitUntil(market, isHittable: true))
    }

    @MainActor
    func testMyComicsFindsTheDrawingAfterALaunch() throws {
        continueAfterFailure = false
        // The work ends a while after the app came to listen, and the stream had nothing to tell of it. On a busy Mac the
        // looks at the line before that take most of a minute.
        let end = "event: done\ndata: {\"rev\":41,\"spentUsd\":0}\n\n"
        let app = try launchWithRuns(AccountScenario.comicsBeingDrawn, attaches: [
            ["status": 200, "pieces": [["text": RunScript.hello], ["afterMs": 60_000, "text": end] as [String: Any]]]
        ])
        let line = app.buttons["run.accessory"]
        let library = app.tab("Library")
        XCTAssertTrue(library.waitToExist(timeout: 15))
        library.tap()
        XCTAssertTrue(app.buttons["library.toolbar.openShared"].waitToExist(timeout: 15))
        XCTAssertFalse(line.exists, "Nothing is asked about their comics before they come to them.")

        show(app.tab("My comics"))
        XCTAssertTrue(line.waitToExist(timeout: 20), "My comics knows of the drawing.")
        XCTAssertEqual(line.label, "Night Market, drawing page 3 of 4")
        let market = app.myComic(AccountScenario.marketID)
        XCTAssertEqual(market.label, line.label + ".", "The card and the line say the same.")
        assertIsOverTheTabBar(line, in: app)
        attachDesignScreenshot(app, named: "run-accessory-found")

        // Nobody heard of any work, and My comics has no more pages than before: there is no end to tell of.
        let working = app.buttons.matching(NSPredicate(
            format: "identifier == %@ AND label CONTAINS %@", "run.accessory", "drawing page"
        )).first
        waitForDismissal(of: working, timeout: 120)
        XCTAssertFalse(line.exists, "The line goes without a word.")
        XCTAssertTrue(comesTrue(within: 15) { market.label.hasPrefix("Night Market. Drawing now,") }, market.label)
    }

    @MainActor
    func testTheLineAtTheLargestTextSize() throws {
        continueAfterFailure = false
        let app = try launchWithRuns(AccountScenario.comics,
                                     attaches: [RunScript.stream([RunScript.hello], ending: "stay")],
                                     arguments: UITestLaunch.largestTextArguments)
        let myComics = app.tab("My comics")
        XCTAssertTrue(myComics.waitToExist(timeout: 15))
        show(myComics)
        let market = app.myComic(AccountScenario.marketID)
        XCTAssertTrue(market.waitToExist(timeout: 15))
        market.tap()
        waitForTheRun(in: app)
        closeStudio(app)
        let line = app.buttons["run.accessory"]
        XCTAssertTrue(line.waitToExist(timeout: 20))
        XCTAssertTrue(comesTrue(within: 20) { line.label == "Night Market, drawing page 3 of 4" }, line.label)
        XCTAssertGreaterThanOrEqual(line.frame.minX, 0)
        XCTAssertLessThanOrEqual(line.frame.maxX, app.frame.maxX, "The line stays inside the screen at AX5.")
        assertIsOverTheTabBar(line, in: app)
        attachDesignScreenshot(app, named: "run-accessory-ax5")
    }

    // MARK: Steps

    @MainActor
    private func waitForTheRun(in app: XCUIApplication) {
        XCTAssertTrue(app.webViews.staticTexts["Drawing: success"].waitToExist(timeout: 90),
                      "The page did not tell the app of its run. Accessibility tree:\n" + app.debugDescription)
    }

    @MainActor
    private func assertIsOverTheTabBar(_ line: XCUIElement, in app: XCUIApplication) {
        let tab = app.tabBars.buttons["Library"]
        XCTAssertTrue(waitUntil(line, isHittable: true))
        XCTAssertTrue(tab.isHittable, "The line covers no tab.")
        XCTAssertLessThanOrEqual(line.frame.maxY, tab.frame.minY + 1, "The line is over the tab bar.")
    }
}
