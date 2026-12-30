import XCTest

/// Reporting a picture of one's own comic from the reader (EXPERIENCE § 4.4): it is about the page on screen, says which,
/// and the End card has nothing to report.
final class ReportPictureTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testAReportIsAboutThePictureOnScreen() throws {
        continueAfterFailure = false
        let id = AccountScenario.marketID
        let report: [String: Any] = [
            "method": "POST", "host": "dreamstreamstudio.ai", "path": "/api/comic/projects/\(id)/report-picture",
            // Only a report about page 2 is taken.
            "steps": [["status": 400, "body": ["error": ["code": "BAD_REQUEST"]], "until": "\"pg_2\""] as [String: Any],
                      ["status": 202, "body": ["ok": true]] as [String: Any]]
        ]
        let routes = [report] + AccountScenario.comics + AccountScenario.marketPages(magentaPicture(), reports: true)
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try AccountScenario.json(routes),
                                          AccountScenario.accountKey: "signedIn"])
        let myComics = app.tab("My comics")
        XCTAssertTrue(myComics.waitToExist(timeout: Self.wait))
        myComics.tap()
        let read = app.myComicRead(id)
        XCTAssertTrue(read.waitToExist(timeout: Self.wait))
        XCTAssertTrue(waitUntil(read, isHittable: true))
        read.tap()
        XCTAssertTrue(app.buttons["Page 1"].waitToExist(timeout: 30))
        let next = app.buttons["reader.nextPage"]
        XCTAssertTrue(waitUntil(next, isHittable: true))
        next.tap()
        XCTAssertTrue(app.buttons["Page 2"].waitToExist(timeout: Self.wait))

        let more = app.buttons["reader.more"]
        XCTAssertTrue(waitUntil(more, isHittable: true))
        more.tap()
        let item = app.reportPictureItem
        XCTAssertTrue(item.waitToExist(timeout: Self.wait))
        attachDesignScreenshot(app, named: "own-reader-more")
        item.tap()

        let send = app.buttons["report.send"]
        XCTAssertTrue(send.waitToExist(timeout: Self.wait))
        XCTAssertEqual(app.staticTexts["report.picture"].label, "Page 2")
        XCTAssertFalse(app.switches["report.page"].exists, "It is about the picture, so there is no page to choose.")
        app.buttons["report.reason.other"].tap()
        XCTAssertTrue(comesTrue(within: Self.wait) { send.isEnabled })
        attachDesignScreenshot(app, named: "report-picture")
        try auditAccessibility(of: app)
        send.tap()
        let thanks = app.staticTexts["report.thanks"]
        XCTAssertTrue(thanks.waitToExist(timeout: 30))
        XCTAssertEqual(thanks.label, "Thanks. We’ll look at it.")
        app.buttons["report.done"].tap()
        waitForDismissal(of: thanks)

        XCTAssertTrue(waitUntil(next, isHittable: true))
        next.tap()
        XCTAssertTrue(app.staticTexts["2 of 4 pages are drawn"].waitToExist(timeout: Self.wait))
        XCTAssertFalse(app.buttons["reader.end.more"].exists, "The End card of one's own comic has nothing to report.")
        XCTAssertFalse(app.buttons["comic.report"].exists)
        XCTAssertTrue(waitUntil(more, isHittable: true))
        more.tap()
        XCTAssertTrue(app.buttons["Reader settings"].waitToExist(timeout: Self.wait))
        XCTAssertFalse(app.reportPictureItem.exists, "No picture is on screen here.")
    }
}
