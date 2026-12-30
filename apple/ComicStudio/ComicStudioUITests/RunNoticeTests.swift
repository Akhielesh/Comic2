import XCTest

/// The end of a drawing, told to somebody who reads meanwhile (EXPERIENCE § 2.5): My comics finds that Night Market is
/// being drawn, the person reads it, and the scripted work ends. The line over the tabs is `RunAccessoryTests`'.
final class RunNoticeTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testTheEndOfTheWorkIsToldOverTheReader() throws {
        continueAfterFailure = false
        let app = try launchWhileDrawing(endsAfter: 60, stay: 900)
        readNightMarket(in: app)
        let notice = waitForRunNotice("Night Market, 2 pages drawn", in: app)
        let open = app.buttons["run.notice.open"], close = app.buttons["run.notice.close"]
        XCTAssertGreaterThanOrEqual(open.frame.height, 44)
        XCTAssertGreaterThanOrEqual(min(close.frame.width, close.frame.height), 44)
        attachDesignScreenshot(app, named: "run-notice")
        // The page under it has its own audits.
        try auditAccessibility(of: app) { $0.element?.identifier.hasPrefix("run.notice") != true }

        showReaderBars(on: "Page 1", in: app)
        XCTAssertTrue(app.buttons["sharedLink.close"].isHittable, "The notice covers none of the reader's controls.")
        let next = app.buttons["reader.nextPage"]
        XCTAssertTrue(waitUntil(next, isHittable: true))
        next.tap()
        XCTAssertTrue(app.buttons["Page 2"].waitToExist(timeout: Self.wait), "Pages turn under it.")
        XCTAssertTrue(notice.exists)

        open.tap()
        let studio = app.webViews.staticTexts.matching(NSPredicate(
            format: "label BEGINSWITH %@ AND label CONTAINS %@", "The studio is at", AccountScenario.marketID
        )).first
        XCTAssertTrue(studio.waitToExist(timeout: 60), "Open leads to the studio at that comic.\n" + app.debugDescription)
        closeStudio(app)
        XCTAssertTrue(app.buttons["Page 2"].waitToExist(timeout: Self.wait), "And back to the same page.")
        XCTAssertFalse(notice.exists, "It was told once.")
    }

    @MainActor
    func testAFinishedNoticeGoesByItselfAndIsNotToldAgain() throws {
        continueAfterFailure = false
        let app = try launchWhileDrawing(endsAfter: 100, stay: 45, look: .dark, arguments: UITestLaunch.largestTextArguments)
        readNightMarket(in: app)
        let notice = waitForRunNotice("Night Market, 2 pages drawn", in: app)
        let open = app.buttons["run.notice.open"].frame, close = app.buttons["run.notice.close"].frame
        attachDesignScreenshot(app, named: "run-notice-ax5-dark")
        XCTAssertGreaterThanOrEqual(min(open.height, close.height, close.width), 44)
        XCTAssertGreaterThanOrEqual(open.minX, 0)
        XCTAssertLessThanOrEqual(close.maxX, app.frame.maxX, "It stays inside the screen at AX5.")
        XCTAssertLessThan(max(open.maxY, close.maxY), app.frame.height / 2, "The lower half stays the page's.")

        waitForDismissal(of: notice, timeout: 120)
        showReaderBars(on: "Page 1", in: app)
        let leave = app.buttons["sharedLink.close"]
        XCTAssertTrue(waitUntil(leave, isHittable: true))
        leave.tap()
        waitForDismissal(of: leave)
        XCTAssertTrue(app.tab("My comics").waitToExist(timeout: Self.wait))
        XCTAssertFalse(app.buttons["run.accessory"].exists, "The tabs do not tell it again.")
    }

    // MARK: Steps

    @MainActor
    private func launchWhileDrawing(endsAfter seconds: Int, stay: Int, look: UITestLook = .light,
                                    arguments: [String] = []) throws -> XCUIApplication {
        try launchWithRuns(AccountScenario.comicsBeingDrawn + AccountScenario.marketPages(magentaPicture()),
                           attaches: [RunScript.ends(after: seconds)], page: RunScript.quietPage,
                           environment: look.environment.merging(["COMIC_UI_TEST_NOTICE_STAY": String(stay)]) { _, new in new },
                           arguments: arguments)
    }

    /// My comics finds the work, and the person opens the comic to read.
    @MainActor
    private func readNightMarket(in app: XCUIApplication) {
        let myComics = app.tab("My comics")
        XCTAssertTrue(myComics.waitToExist(timeout: Self.wait))
        myComics.tap()
        let line = app.buttons["run.accessory"]
        XCTAssertTrue(line.waitToExist(timeout: 20), "My comics knows of the drawing.")
        let read = app.myComicRead(AccountScenario.marketID)
        XCTAssertTrue(read.waitToExist(timeout: Self.wait))
        // At the largest text the button is further down. It has to be clear of the line and the tab bar.
        for _ in 0..<8 {
            if read.frame.maxY < line.frame.minY - 4 { break }
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.6))
                .press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.35)),
                       withVelocity: .slow, thenHoldForDuration: 0.2)
        }
        XCTAssertTrue(waitUntil(read, isHittable: true))
        read.tap()
        XCTAssertTrue(app.buttons["Page 1"].waitToExist(timeout: 30))
    }
}
