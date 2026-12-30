import XCTest

/// A link to a series: its page, its first issue over it, and the way on to the next. The series is answered once and
/// gone after that, so a second question about it would show.
final class SeriesLinkTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testASeriesLeadsFromIssueToIssueWithOneReadOfItsPage() throws {
        continueAfterFailure = false
        let answers: [String: [Any]] = [
            SeriesScript.series: [SeriesScript.seriesPage(), "gone"],
            SeriesScript.first: [SeriesScript.issue(SeriesScript.first)]
        ]
        let app = launchApp(environment: try SeriesScript.environment(opening: SeriesScript.series, answers: answers))
        let start = app.buttons["set.start"]
        XCTAssertTrue(start.waitToExist(timeout: 30))
        XCTAssertEqual(start.label, "Start with Issue 1")
        XCTAssertEqual(app.staticTexts["publishedPage.facts"].label, "Series · 2 issues · Rated PG")
        attachDesignScreenshot(app, named: "series-page")
        let third = app.buttons["set.issue.3"]
        scroll(app, to: third)
        XCTAssertTrue(third.label.hasPrefix("Issue 3, The Quiet Fleet, Arrives "), third.label)
        scroll(app, to: start, isAbove: true)
        start.tap()

        let title = app.buttons["reader.series"]
        XCTAssertTrue(title.waitToExist(timeout: 30), "The issue opens and names its series.")
        XCTAssertEqual(title.label, "The Lantern Tide, Moon Pirates, Issue 1 of 2")
        let next = app.buttons["reader.nextPage"]
        XCTAssertTrue(waitUntil(next, isHittable: true))
        next.tap()
        XCTAssertTrue(app.buttons["Page 2"].waitToExist(timeout: Self.wait))
        // The series lies under it, with a Close of its own.
        app.navigationBars["The Lantern Tide"].buttons["sharedLink.close"].tap()
        waitForDismissal(of: title)

        XCTAssertTrue(waitUntil(start, isHittable: true), "Close comes back to the series.")
        XCTAssertTrue(comesTrue(within: Self.wait) { start.label == "Continue Issue 1, page 2" }, start.label)
        let first = app.buttons["set.issue.1"]
        scroll(app, to: first)
        XCTAssertEqual(first.label, "Issue 1, The Lantern Tide, Page 2 of 3")
        first.tap()

        XCTAssertTrue(title.waitToExist(timeout: 30))
        XCTAssertTrue(app.buttons["Page 2"].waitToExist(timeout: Self.wait))
        next.tap()
        XCTAssertTrue(app.buttons["Page 3"].waitToExist(timeout: Self.wait))
        next.tap()
        let story = app.buttons["reader.end.next"]
        XCTAssertTrue(story.waitToExist(timeout: Self.wait))
        XCTAssertEqual(story.label, "Next: Issue 2, Salt and Stars", "The catalog knows none of them: the series' page does.")

        XCTAssertTrue(waitUntil(title, isHittable: true))
        title.tap()
        waitForDismissal(of: title)
        scroll(app, to: start, isAbove: true)
        XCTAssertEqual(start.label, "Read Issue 2", "The page was under the reader, which closed.")

        // The same page at the largest text size, in the dark.
        XCUIDevice.shared.appearance = .dark
        addTeardownBlock { @MainActor in XCUIDevice.shared.appearance = .light }
        let large = launchApp(environment: try SeriesScript.environment(opening: SeriesScript.series, answers: answers),
                              arguments: UITestLaunch.largestTextArguments)
        XCTAssertTrue(large.staticTexts["publishedPage.title"].waitToExist(timeout: 30))
        attachDesignScreenshot(large, named: "series-page-largest-dark")
        scroll(large, to: large.buttons["set.start"])
        scroll(large, to: large.buttons["set.issue.1"])
        attachDesignScreenshot(large, named: "series-rows-largest-dark")
    }
}
