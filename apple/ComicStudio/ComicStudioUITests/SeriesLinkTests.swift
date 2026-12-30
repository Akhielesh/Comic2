import XCTest

/// A series: the link to its page, its first issue over it and the way on to the next, what its page offers for an issue
/// and for all of them, and the ways to that page from the Library's shelf and from a comic's own page.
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
        let environment = try SeriesScript.environment(opening: SeriesScript.series, answers: answers)
        let large = launchApp(environment: environment.inTheDark, arguments: UITestLaunch.largestTextArguments)
        XCTAssertTrue(large.staticTexts["publishedPage.title"].waitToExist(timeout: 30))
        XCTAssertTrue(isDark(large))
        attachDesignScreenshot(large, named: "series-page-largest-dark")
        scroll(large, to: large.buttons["set.start"])
        scroll(large, to: large.buttons["set.issue.1"])
        attachDesignScreenshot(large, named: "series-rows-largest-dark")
    }

    /// One question for every issue that is out, a mark on each once it has come, and both can be read without a connection.
    @MainActor
    func testAllIssuesAreKeptWithOneQuestion() throws {
        continueAfterFailure = false
        var environment = try SeriesScript.environment(opening: SeriesScript.series, answers: [
            SeriesScript.series: [SeriesScript.seriesPage()],
            SeriesScript.first: [try SeriesScript.ownIssue(SeriesScript.first)],
            SeriesScript.second: [try SeriesScript.ownIssue(SeriesScript.second)]
        ])
        environment["COMIC_UI_TEST_OFFLINE_COPIES"] = "fresh"
        let app = launchApp(environment: environment)
        let question = askToKeepAll(in: app)
        XCTAssertTrue(question.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "About ")).first.exists,
                      "The size comes before the download.")
        attachDesignScreenshot(app, named: "series-keep-all-question")
        question.buttons["Keep offline"].tap()
        // The note at the end is hidden from XCTest as it is from VoiceOver, which hears it: the picture shows it.
        for number in 1...2 {
            let issue = app.buttons["set.issue.\(number)"]
            scroll(app, to: issue)
            XCTAssertTrue(comesTrue(within: 30) { issue.label.hasSuffix(", kept offline") }, issue.label)
        }
        attachDesignScreenshot(app, named: "series-issues-kept")
        try auditSeriesPage(app)
        app.buttons["set.more"].tap()
        XCTAssertTrue(app.comicMenuItem("set.report", named: "Report this series").waitToExist(timeout: Self.wait))
        XCTAssertFalse(app.comicMenuItem("set.keepAll", named: "Keep all issues offline").exists, "Nothing is missing.")

        // Without a connection both stand on the Library's first shelf.
        let offline = launchApp(environment: [
            "COMIC_UI_TEST_OFFLINE_COPIES": "keep", "COMIC_UI_TEST_NETWORK": "none",
            "COMIC_UI_TEST_SCENARIO": try libraryScenario()
        ])
        XCTAssertTrue(offline.staticTexts["Kept offline"].waitToExist(timeout: 30))
        XCTAssertTrue(offline.libraryCover(SeriesScript.first).waitToExist(timeout: Self.wait))
        XCTAssertTrue(offline.libraryCover(SeriesScript.second).waitToExist(timeout: Self.wait))

        // The rows with their marks and the question, at the largest text size, in the dark.
        environment["COMIC_UI_TEST_OFFLINE_COPIES"] = "keep"
        let rows = launchApp(environment: environment.inTheDark, arguments: UITestLaunch.largestTextArguments)
        XCTAssertTrue(rows.staticTexts["publishedPage.title"].waitToExist(timeout: 30))
        comeDown(to: rows.buttons["set.issue.1"], in: rows)
        XCTAssertTrue(comesTrue(within: Self.wait) { rows.buttons["set.issue.1"].label.hasSuffix(", kept offline") })
        attachDesignScreenshot(rows, named: "series-issues-kept-largest-dark")
        environment["COMIC_UI_TEST_OFFLINE_COPIES"] = "fresh"
        let large = launchApp(environment: environment.inTheDark, arguments: UITestLaunch.largestTextArguments)
        _ = askToKeepAll(in: large)
        XCTAssertTrue(isDark(large))
        attachDesignScreenshot(large, named: "series-keep-all-question-largest-dark")
    }

    /// From More on the series' page to the question.
    @MainActor
    private func askToKeepAll(in app: XCUIApplication) -> XCUIElement {
        let more = app.buttons["set.more"]
        XCTAssertTrue(more.waitToExist(timeout: 30))
        XCTAssertTrue(waitUntil(more, isHittable: true))
        more.tap()
        let keep = app.comicMenuItem("set.keepAll", named: "Keep all issues offline")
        XCTAssertTrue(keep.waitToExist(timeout: Self.wait))
        keep.tap()
        let question = app.alerts["Keep 2 issues offline?"]
        XCTAssertTrue(question.waitToExist(timeout: 30), "One question for both.")
        return question
    }

    /// An issue's long press offers what its cover in the Library does. In a series that opens from its link alone there
    /// is nothing that would stay on the device.
    @MainActor
    func testAnIssueHasACoversMenuAndComesBackWithUndo() throws {
        continueAfterFailure = false
        let page = SeriesScript.seriesPage()
        let app = launchApp(environment: try SeriesScript.environment(opening: SeriesScript.series,
                                                                      answers: [SeriesScript.series: [page]]))
        let first = openIssueMenu(in: app)
        for title in ["Read", "Read to me", "Keep offline", "Copy link", "Report this comic"] {
            XCTAssertTrue(app.buttons[title].exists, title)
        }
        attachDesignScreenshot(app, named: "series-issue-menu")
        app.comicMenuItem("comic.hide", named: "Hide this comic").tap()
        let undo = app.buttons["hidden.undo"]
        XCTAssertTrue(undo.waitToExist(timeout: Self.wait))
        waitForDismissal(of: first)
        attachDesignScreenshot(app, named: "series-issue-hidden")
        undo.tap()
        XCTAssertTrue(first.waitToExist(timeout: Self.wait), "Undo brings the row back.")

        let unlisted = launchApp(environment: try SeriesScript.environment(
            opening: SeriesScript.series, answers: [SeriesScript.series: [SeriesScript.unlisted(page)]]
        ))
        _ = openIssueMenu(in: unlisted)
        XCTAssertTrue(unlisted.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Share")).first.exists)
        for title in ["Read to me", "Keep offline", "Copy link", "Report this comic", "Hide this comic"] {
            XCTAssertFalse(unlisted.buttons[title].exists, title)
        }
    }

    @MainActor
    private func openIssueMenu(in app: XCUIApplication) -> XCUIElement {
        XCTAssertTrue(app.buttons["set.start"].waitToExist(timeout: 30))
        let first = app.buttons["set.issue.1"]
        scroll(app, to: first)
        first.press(forDuration: 1.2)
        XCTAssertTrue(app.comicMenuItem("set.issue.read", named: "Read").waitToExist(timeout: Self.wait))
        return first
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
        // The audit tries every text size, which can move the list.
        comeDown(to: shelf, in: app)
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
        let large = launchApp(environment: environment.inTheDark, arguments: UITestLaunch.largestTextArguments)
        XCTAssertTrue(large.buttons["library.featured"].waitToExist(timeout: 30))
        XCTAssertTrue(isDark(large))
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
