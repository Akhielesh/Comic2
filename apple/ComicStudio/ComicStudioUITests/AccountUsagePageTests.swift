import XCTest

/// Usage in Account (EXPERIENCE § 4.6.23, 4.6.24, 8.9), with scripted answers: a read that fails says so and never shows a
/// made-up figure, Try again brings the share left, and a young creator reads their own words at the largest text size.
final class AccountUsagePageTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testAFailedReadSaysSoAndThenTheShareIsThere() throws {
        continueAfterFailure = false
        // The sheet and the page each read once when they open.
        let app = launchSignedIn(try UsageScenario.json(
            caps: [:], allowance: [UsageScenario.refused, UsageScenario.refused, UsageScenario.left(62, pages: 95)]
        ))
        openAccount(in: app)
        let row = app.buttons.matching(identifier: "account.usage").first
        XCTAssertTrue(row.waitForExistence(timeout: Self.wait))
        XCTAssertEqual(app.buttons["account.settings"].label, "Studio settings")
        XCTAssertTrue(waitUntil(row, isHittable: true))
        row.tap()

        let problem = app.staticTexts["usage.problem"]
        XCTAssertTrue(problem.waitForExistence(timeout: Self.wait))
        XCTAssertEqual(problem.label, "Couldn’t read your usage just now.")
        let figure = app.descendants(matching: .any).matching(identifier: "usage.figure").first
        XCTAssertFalse(figure.exists, "Nothing read yet is not 0%.")
        let retry = app.buttons["usage.retry"]
        // Once more when the sheet's read and the page's were one and the same.
        for _ in 0..<2 where !figure.exists {
            retry.tap()
            _ = figure.waitForExistence(timeout: Self.wait)
        }
        XCTAssertTrue(figure.exists, "Try again brings the share left.")
        XCTAssertEqual(figure.label, "Usage left")
        XCTAssertEqual((figure.value as? String)?.hasPrefix("62%, updated "), true)
        XCTAssertTrue(app.staticTexts["About 95 standard comic pages left"].exists)
        XCTAssertFalse(problem.exists)
        attachDesignScreenshot(app, named: "account-usage")
        // The audit's own Dynamic Type check names a different line each run, as in My comics; the test below opens the
        // page at the largest size.
        try auditAccessibility(of: app) { $0.auditType == .dynamicType }

        app.navigationBars["Usage"].buttons.first.tap()
        let known = app.buttons.matching(identifier: "account.usage")
            .matching(NSPredicate(format: "label CONTAINS %@ OR value CONTAINS %@", "62%", "62%")).first
        XCTAssertTrue(known.waitForExistence(timeout: Self.wait), "The row has the figure too.")
    }

    @MainActor
    func testAYoungCreatorsWordsAtTheLargestTextSize() throws {
        continueAfterFailure = false
        let app = launchSignedIn(
            try UsageScenario.json(caps: ["youngCreator": true], allowance: [UsageScenario.left(0, pages: 0)]),
            arguments: UITestLaunch.largestTextArguments
        )
        openAccount(in: app)
        let row = app.buttons.matching(identifier: "account.usage").first
        scroll(to: row, in: app)
        let known = app.buttons.matching(identifier: "account.usage")
            .matching(NSPredicate(format: "label CONTAINS %@", "Drawing time is used up")).first
        XCTAssertTrue(known.waitForExistence(timeout: Self.wait))
        XCTAssertTrue(waitUntil(row, isHittable: true))
        row.tap()

        let figure = app.descendants(matching: .any).matching(identifier: "usage.figure").first
        XCTAssertTrue(figure.waitForExistence(timeout: Self.wait))
        XCTAssertEqual(figure.label, "Drawing time is used up")
        XCTAssertGreaterThanOrEqual(figure.frame.minX, 0)
        XCTAssertLessThanOrEqual(figure.frame.maxX, app.frame.maxX, "The words and the gauge stay inside the screen.")
        let ask = app.staticTexts["Ask a grown-up for more"]
        scroll(to: ask, in: app)
        XCTAssertTrue(ask.exists)
        for never in ["%", "$", "credit"] {
            let found = app.staticTexts.matching(NSPredicate(format: "label CONTAINS[c] %@", never))
            XCTAssertEqual(found.count, 0, "A young creator never reads \(never) here.")
        }
    }

    @MainActor
    private func launchSignedIn(_ scenario: String, arguments: [String] = []) -> XCUIApplication {
        launchApp(environment: ["COMIC_UI_TEST_SCENARIO": scenario, AccountScenario.accountKey: "signedIn"],
                  arguments: arguments)
    }

    @MainActor
    private func openAccount(in app: XCUIApplication) {
        let avatar = app.buttons.matching(identifier: "shell.account").first
        XCTAssertTrue(waitUntil(avatar, isHittable: true))
        avatar.tap()
        XCTAssertTrue(app.buttons["account.done"].waitForExistence(timeout: Self.wait))
    }

    /// A list's rows exist only once they are near the screen.
    @MainActor
    private func scroll(to element: XCUIElement, in app: XCUIApplication) {
        for _ in 0..<4 where !element.waitForExistence(timeout: 3) || !element.isHittable {
            app.swipeUp(velocity: .slow)
        }
    }
}
