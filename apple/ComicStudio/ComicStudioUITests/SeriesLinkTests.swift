import XCTest

/// A series: the link to its page, its first issue over it and the way on to the next, and the ways to that page from
/// the Library's shelf and from a comic's own page.
final class SeriesLinkTests: XCTestCase {
    private static let wait: TimeInterval = 15

    /// The series is answered once and gone after that, so a second question about it would show.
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

    /// The shelf has an issue the newest comics do not. With the kids-friendly filter, which leaves that issue out, the
    /// same tap opens the Library's own list instead of the page, which would show it.
    @MainActor
    func testTheLibraryLeadsToTheWholeSeries() throws {
        continueAfterFailure = false
        let environment = try SeriesScript.library(try libraryScenario())
        let app = launchApp(environment: environment)
        XCTAssertTrue(app.buttons["library.featured"].waitToExist(timeout: 30))
        let older = app.libraryCover(SeriesScript.first), newer = app.libraryCover(SeriesScript.second)
        XCTAssertTrue(older.waitToExist(timeout: Self.wait), "The shelf has the issue that is not among the newest.")
        bringCoverIntoReach(older, in: app)
        let shelf = app.seriesShelfTitle
        XCTAssertEqual(shelf.label, "Moon Pirates, series, see all issues")
        try auditControls([shelf.identifier], of: app)
        attachDesignScreenshot(app, named: "series-shelf")
        let place = shelf.frame.minY
        shelf.tap()
        let start = app.buttons["set.start"], close = app.buttons["sharedLink.close"]
        XCTAssertTrue(start.waitToExist(timeout: 30), "The title opens the series' own page.")
        close.tap()
        waitForDismissal(of: start)
        XCTAssertTrue(waitUntil(shelf, isHittable: true))
        XCTAssertEqual(shelf.frame.minY, place, accuracy: 2, "The Library is where it was.")

        older.tap()
        let line = app.comicSeriesLine
        XCTAssertTrue(waitUntil(line, isHittable: true))
        XCTAssertEqual(line.label, "Issue 1 of 3 in Moon Pirates")
        try auditControls([line.identifier], of: app)
        attachDesignScreenshot(app, named: "comic-page-series")
        line.tap()
        XCTAssertTrue(start.waitToExist(timeout: 30), "The line opens it too.")
        close.tap()
        waitForDismissal(of: start)
        XCTAssertTrue(waitUntil(line, isHittable: true), "Close comes back to the comic's page.")

        app.navigationBars.buttons.first.tap()
        let filter = app.buttons["library.filter"]
        scroll(app, to: filter, isAbove: true)
        filter.tap()
        let kids = app.comicMenuItem("library.filter.kidsFriendly", named: "Kids-friendly")
        XCTAssertTrue(kids.waitToExist(timeout: Self.wait))
        kids.tap()
        XCTAssertTrue(comesTrue(within: Self.wait) { filter.value as? String == "Kids-friendly" })
        bringCoverIntoReach(newer, in: app)
        newer.tap()
        XCTAssertTrue(waitUntil(line, isHittable: true))
        line.tap()
        XCTAssertTrue(app.navigationBars["Moon Pirates"].waitToExist(timeout: Self.wait), "The Library's own list opens.")
        XCTAssertTrue(newer.waitToExist(timeout: Self.wait))
        XCTAssertFalse(older.exists, "The filter leaves the PG-13 issue out.")
        XCTAssertFalse(start.exists)
        XCTAssertFalse(app.buttons["shelf.seriesPage"].exists, "The page would show that issue.")

        // The shelf and the comic's page at the largest text size, in the dark.
        XCUIDevice.shared.appearance = .dark
        addTeardownBlock { @MainActor in XCUIDevice.shared.appearance = .light }
        let large = launchApp(environment: environment, arguments: UITestLaunch.largestTextArguments)
        XCTAssertTrue(large.buttons["library.featured"].waitToExist(timeout: 30))
        comeDown(to: large.seriesShelfTitle, in: large)
        XCTAssertGreaterThan(large.seriesShelfTitle.frame.height, 120, "The title and its way on grow, one over the other.")
        attachDesignScreenshot(large, named: "series-shelf-largest-dark")
        comeDown(to: large.libraryCover(SeriesScript.first), in: large)
        large.libraryCover(SeriesScript.first).tap()
        comeDown(to: large.comicSeriesLine, in: large)
        XCTAssertGreaterThan(large.comicSeriesLine.frame.height, 60, "The line grows with the text.")
        XCTAssertLessThanOrEqual(large.comicSeriesLine.frame.maxX, large.frame.maxX)
        attachDesignScreenshot(large, named: "comic-page-series-largest-dark")
    }
}
