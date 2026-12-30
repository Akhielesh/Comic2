import XCTest

/// The notice over the reader on iPad, for a comic that waits for its person: it stands in the middle of the top, and
/// closed there it still waits over the tabs.
final class RunNoticeiPadTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testAComicThatNeedsThePersonStaysOverTheTabs() throws {
        continueAfterFailure = false
        let app = try launchWithRuns(AccountScenario.comics + AccountScenario.marketPages(magentaPicture()),
                                     attaches: [RunScript.ends(after: 60)])
        let myComics = app.tab("My comics")
        XCTAssertTrue(myComics.waitToExist(timeout: Self.wait))
        myComics.tap()
        let market = app.myComic(AccountScenario.marketID)
        XCTAssertTrue(market.waitToExist(timeout: Self.wait))
        market.tap()
        XCTAssertTrue(app.webViews.staticTexts["Drawing: success"].waitToExist(timeout: 30), app.debugDescription)
        closeStudio(app)
        let line = app.buttons["run.accessory"]
        XCTAssertTrue(line.waitToExist(timeout: 20))
        let read = app.myComicRead(AccountScenario.marketID)
        XCTAssertTrue(waitUntil(read, isHittable: true))
        read.tap()
        XCTAssertTrue(app.buttons["Page 1"].waitToExist(timeout: 30))

        let notice = waitForRunNotice("Night Market needs you", in: app)
        let close = app.buttons["run.notice.close"]
        let left = notice.frame.minX, right = close.frame.maxX
        XCTAssertLessThanOrEqual(right - left, 480)
        XCTAssertEqual((left + right) / 2, app.frame.midX, accuracy: 40, "It stands in the middle.")
        attachDesignScreenshot(app, named: "ipad-run-notice")
        try auditAccessibility(of: app) { $0.element?.identifier.hasPrefix("run.notice") != true }

        close.tap()
        waitForDismissal(of: notice)
        showReaderBars(on: "Page 1", in: app)
        let leave = app.buttons["sharedLink.close"]
        XCTAssertTrue(waitUntil(leave, isHittable: true))
        leave.tap()
        waitForDismissal(of: leave)
        XCTAssertTrue(line.waitToExist(timeout: Self.wait), "It waits over the tabs until the person comes.")
        XCTAssertEqual(line.label, "Night Market needs you")
    }
}
