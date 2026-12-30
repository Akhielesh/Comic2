import XCTest

/// The page of a series on iPad, upright and on its side, and what can be reported of it; and the ways to it from the
/// Library, from a comic's own page and from the end of the last issue that is out.
final class SeriesLinkiPadTests: XCTestCase {
    @MainActor
    func testTheSeriesPageFillsAWideWindowAndCanBeReported() throws {
        continueAfterFailure = false
        let app = launchApp(environment: try SeriesScript.environment(
            opening: SeriesScript.series, answers: [SeriesScript.series: [SeriesScript.seriesPage()]]
        ))
        let start = app.buttons["set.start"]
        XCTAssertTrue(start.waitToExist(timeout: 30))
        attachDesignScreenshot(app, named: "ipad-series-page")

        XCUIDevice.shared.orientation = .landscapeLeft
        XCTAssertTrue(comesTrue(within: 30) { app.frame.width > app.frame.height })
        let first = app.buttons["set.issue.1"], second = app.buttons["set.issue.2"]
        scroll(app, to: second)
        XCTAssertEqual(first.frame.minY, second.frame.minY, accuracy: 1, "Two rows stand side by side.")
        attachDesignScreenshot(app, named: "ipad-series-page-landscape")

        let more = app.buttons["set.more"]
        XCTAssertTrue(waitUntil(more, isHittable: true))
        more.tap()
        let report = app.comicMenuItem("set.report", named: "Report this series")
        XCTAssertTrue(report.waitToExist(timeout: 15))
        report.tap()
        let cancel = app.buttons["report.cancel"]
        XCTAssertTrue(cancel.waitToExist(timeout: 15))
        XCTAssertTrue(app.navigationBars["Report this series"].exists)
        cancel.tap()
        waitForDismissal(of: cancel)
        XCTAssertTrue(waitUntil(more, isHittable: true), "The series is still there.")
        XCUIDevice.shared.orientation = .portrait
    }

    @MainActor
    func testTheShelfTheComicsPageAndTheEndLeadToTheSeries() throws {
        continueAfterFailure = false
        let environment = try SeriesScript.library(try libraryScenario())
        let app = launchApp(environment: environment)
        XCTAssertTrue(app.buttons["library.featured"].waitToExist(timeout: 30))
        let shelf = app.seriesShelfTitle, second = SeriesScript.second
        XCTAssertTrue(app.libraryCover(SeriesScript.first).waitToExist(timeout: 15), "The shelf has the older issue.")
        comeDown(to: shelf, in: app)
        try auditControls([shelf.identifier], of: app)
        // The audit tries every text size, which can move the list.
        comeDown(to: shelf, in: app)
        attachDesignScreenshot(app, named: "ipad-series-shelf")
        shelf.tap()
        let start = app.buttons["set.start"]
        XCTAssertTrue(start.waitToExist(timeout: 30))
        app.buttons["sharedLink.close"].tap()
        waitForDismissal(of: start)
        XCTAssertTrue(waitUntil(shelf, isHittable: true), "Close comes back to the shelf.")

        openThePage(of: second, in: app)
        XCTAssertEqual(app.comicSeriesLine.label, "Issue 2 of 3 in Moon Pirates")
        try auditControls([app.comicSeriesLine.identifier], of: app)
        attachDesignScreenshot(app, named: "ipad-comic-page-series")
        readToTheEnd(in: app)
        let calendar = app.buttons["reader.end.calendar"], series = app.buttons["reader.end.series"]
        XCTAssertTrue(calendar.waitToExist(timeout: 15))
        XCTAssertEqual(calendar.frame.minY, series.frame.minY, accuracy: 1, "The two stand side by side.")
        try auditControls(["reader.end.arrives", "reader.end.calendar", "reader.end.series"], of: app)
        attachDesignScreenshot(app, named: "ipad-end-card-arrives")
        series.tap()
        XCTAssertTrue(start.waitToExist(timeout: 30), "The series' page opens over the comic.")

        // The same three at the largest text size, in the dark.
        let large = launchApp(environment: environment.inTheDark, arguments: UITestLaunch.largestTextArguments)
        XCTAssertTrue(large.buttons["library.featured"].waitToExist(timeout: 30))
        XCTAssertTrue(isDark(large))
        comeDown(to: large.seriesShelfTitle, in: large)
        attachDesignScreenshot(large, named: "ipad-series-shelf-largest-dark")
        openThePage(of: second, in: large)
        attachDesignScreenshot(large, named: "ipad-comic-page-series-largest-dark")
        readToTheEnd(in: large)
        comeDown(to: large.staticTexts["reader.end.arrives"], in: large)
        attachDesignScreenshot(large, named: "ipad-end-card-arrives-largest-dark")
    }

    /// From the shelf of its series; it is among the new comics too, which stand above.
    @MainActor
    private func openThePage(of comic: String, in app: XCUIApplication) {
        let covers = app.buttons.matching(identifier: "library.comic." + comic)
        XCTAssertTrue(comesTrue(within: 15) { covers.count > 1 })
        let cover = covers.element(boundBy: covers.count - 1)
        comeDown(to: cover, in: app)
        cover.tap()
        comeDown(to: app.comicSeriesLine, in: app)
    }

    @MainActor
    private func readToTheEnd(in app: XCUIApplication) {
        let read = app.buttons["comic.read"], next = app.buttons["reader.nextPage"]
        comeDown(to: read, in: app)
        read.tap()
        XCTAssertTrue(next.waitToExist(timeout: 30))
        for page in 1...3 {
            XCTAssertTrue(app.buttons["Page \(page)"].waitToExist(timeout: 15))
            XCTAssertTrue(waitUntil(next, isHittable: true))
            next.tap()
        }
    }
}
