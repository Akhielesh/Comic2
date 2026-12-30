import XCTest

/// The studio on its way (EXPERIENCE.md § 2.4): when its page does not come, the words say so and offer Try again, and
/// Close works all along; and a page that leaves its look to the device follows it. `COMIC_UI_TEST_STUDIO_SILENT` lets
/// nothing answer for the page until Try again is tapped, and brings the words of the wait that many times sooner
/// (`Workspace/StudioTestPage.swift`). At the largest text Close is as easy to hit as ever.
final class StudioWaitingTests: XCTestCase {
    /// A busy Mac can take half a minute to start the process for the app's first web page.
    private static let pageWait: TimeInterval = 90

    @MainActor
    func testAPageThatNeverAnswersOffersTryAgain() throws {
        continueAfterFailure = false
        let app = launchApp(environment: [
            AccountScenario.accountKey: "signedIn", "COMIC_UI_TEST_STUDIO_SILENT": "8"
        ])
        app.openStudioWorkspace()
        let tryAgain = app.buttons["workspace.tryAgain"]
        let close = app.buttons["workspace.close"]
        XCTAssertTrue(tryAgain.waitToExist(timeout: Self.pageWait), "A long wait offers Try again.\n" + app.debugDescription)
        XCTAssertTrue(app.staticTexts["This is taking longer than usual. Check your connection."].exists,
                      "The words above it are read out too.")
        XCTAssertTrue(close.isHittable, "Close stays where it is.")
        attachDesignScreenshot(app, named: "studio-slow")

        close.tap()
        waitForDismissal(of: close)
        app.reopenStudioWorkspace()
        XCTAssertTrue(tryAgain.waitToExist(timeout: Self.pageWait), "Opened again, it is a new wait.")
        XCTAssertTrue(waitUntil(tryAgain, isHittable: true))
        tryAgain.tap()
        XCTAssertTrue(app.webViews.staticTexts["The studio is open."].waitToExist(timeout: Self.pageWait),
                      "Try again loads the page.\n" + app.debugDescription)
        waitForDismissal(of: tryAgain)
        XCTAssertTrue(close.isHittable)
    }

    @MainActor
    func testTheStudioIsDarkWhereTheDeviceIs() throws {
        continueAfterFailure = false
        let app = launchApp(environment: [
            AccountScenario.accountKey: "signedIn", "COMIC_UI_TEST_STUDIO_PAGE": Self.page
        ].inTheDark, arguments: UITestLaunch.largestTextArguments)
        app.openStudioWorkspace()
        XCTAssertTrue(app.webViews.staticTexts["The studio is dark."].waitToExist(timeout: Self.pageWait),
                      app.debugDescription)
        let close = app.buttons["workspace.close"]
        XCTAssertTrue(waitUntil(close, isHittable: true))
        XCTAssertTrue(isDark(app), "What the app draws around the page is dark too.")
        // The cross stands inside its circle, whatever the text size.
        attachDesignScreenshot(app, named: "studio-dark")
        UITestLook.light.turnOn()
        XCTAssertTrue(app.webViews.staticTexts["The studio is light."].waitToExist(timeout: Self.pageWait),
                      "It follows the device while it is open.\n" + app.debugDescription)

        // Near the edge of the 48 points that Close takes a touch on.
        close.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).withOffset(CGVector(dx: -23, dy: 0)).tap()
        waitForDismissal(of: close)
    }

    /// A studio in which no look was chosen: the device's decides.
    private static let page = """
    <!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">
    <title>Studio</title><style>:root { color-scheme: light dark; font: 17px -apple-system; } body { padding: 96px 24px; }</style>
    </head><body><h1>Night Market</h1><p id="look"></p><script>
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const say = () => { look.textContent = 'The studio is ' + (dark.matches ? 'dark.' : 'light.'); };
    dark.addEventListener('change', say);
    say();
    </script></body></html>
    """
}
