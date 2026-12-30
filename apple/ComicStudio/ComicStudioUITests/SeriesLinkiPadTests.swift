import XCTest

/// The page of a series on iPad, upright and on its side, and what can be reported of it.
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
}
