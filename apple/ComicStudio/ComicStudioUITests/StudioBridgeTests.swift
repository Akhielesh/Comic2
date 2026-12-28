import XCTest

/// The Studio inside the app (docs/ios/README.md § 3): the page and the app agree on bridge version 2, a swipe from the
/// edge closes the page's own dialog first and the workspace only at the Studio's start, the native Close steps aside only
/// while the page shows a header of its own, the page's own way out closes the workspace, and opening it again shows the page as it was. The studio is `studio-bridge-fixture.html`, loaded at the
/// comics origin without the network.
final class StudioBridgeTests: XCTestCase {
    private static let pageWait: TimeInterval = 20

    @MainActor
    func testBackLeavesTheStudioOneStepAtATimeAndItStaysAsItWas() throws {
        let app = try launchBridgePage()
        XCTAssertTrue(app.webViews.staticTexts["USA true true unavailable"].exists,
                      "The page gets the storefront's answer, and an action nobody serves is unavailable.\n"
                          + app.debugDescription)
        app.webViews.buttons["Add a panel"].tap()
        XCTAssertTrue(app.webViews.staticTexts["Panels: 1"].waitForExistence(timeout: Self.pageWait))

        app.webViews.buttons["Open a dialog"].tap()
        XCTAssertTrue(app.webViews.staticTexts["Dialog open"].waitForExistence(timeout: Self.pageWait))
        swipeBack(app)
        XCTAssertTrue(app.webViews.staticTexts["Dialog closed"].waitForExistence(timeout: Self.pageWait),
                      "Back closes the page's dialog first.")
        let close = app.buttons["workspace.close"]
        XCTAssertTrue(close.exists, "The workspace stays while the page had something to close.")

        swipeBack(app)
        XCTAssertTrue(waitUntilGone(close), "Back at the Studio's start closes the workspace.")

        app.openStudioWorkspace()
        XCTAssertTrue(app.webViews.staticTexts["Panels: 1"].waitForExistence(timeout: Self.pageWait),
                      "Opening the workspace again shows the page as it was.")
        attachDesignScreenshot(app, named: "studio-bridge")
    }

    @MainActor
    func testCloseStepsAsideOnlyForAHeaderOnScreenAndThePageCanLeave() throws {
        let app = try launchBridgePage()
        let close = app.buttons["workspace.close"]
        XCTAssertTrue(close.waitForExistence(timeout: Self.pageWait), "A header the page only keeps hides nothing.")
        app.webViews.buttons["Show the header"].tap()
        XCTAssertTrue(waitUntilGone(close), "A header on screen has its own way out.")
        app.webViews.buttons["Hide the header"].tap()
        XCTAssertTrue(close.waitForExistence(timeout: Self.pageWait), "Close comes back with the header out of sight.")

        app.webViews.buttons["Leave the studio"].tap()
        XCTAssertTrue(waitUntilGone(close), "The page's own way out closes the workspace.")
    }

    @MainActor
    private func launchBridgePage() throws -> XCUIApplication {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .portrait
        let fixture = try XCTUnwrap(Bundle(for: StudioBridgeTests.self).url(forResource: "studio-bridge-fixture",
                                                                            withExtension: "html"))
        let app = XCUIApplication()
        app.launchEnvironment["COMIC_UI_TEST_SCENARIO"] = UITestLaunch.offlineScenario
        app.launchEnvironment["COMIC_UI_TEST_STOREFRONT"] = "USA"
        app.launchEnvironment["COMIC_UI_TEST_STUDIO_PAGE"] = try String(contentsOf: fixture, encoding: .utf8)
        app.launch()
        app.openStudioWorkspace()
        XCTAssertTrue(app.webViews.staticTexts["Bridge 2: 4 actions"].waitForExistence(timeout: 30),
                      "The page and the app did not agree on the bridge. Accessibility tree:\n" + app.debugDescription)
        return app
    }

    @MainActor
    private func swipeBack(_ app: XCUIApplication) {
        let edge = app.coordinate(withNormalizedOffset: CGVector(dx: 0.001, dy: 0.6))
        edge.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.6)))
    }

    @MainActor
    private func waitUntilGone(_ element: XCUIElement) -> Bool {
        let gone = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: element)
        return XCTWaiter().wait(for: [gone], timeout: Self.pageWait) == .completed
    }
}
