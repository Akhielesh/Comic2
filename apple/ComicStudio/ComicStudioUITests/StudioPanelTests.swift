import XCTest

/// The studio web view with nothing of a browser around it (P3a: R77, app-map bugs 3 and 4). The studio is a test page,
/// `studio-fixture.html`, that a Debug simulator build loads at the comics origin through `COMIC_UI_TEST_STUDIO_PAGE`
/// (no network), so the real navigation rules and panels run: the page's alert, confirm and prompt are native alerts
/// whose answers reach the page, also when the page sits in a sheet; a mailto: link leaves the page where it is; a link
/// to another site opens an in-app Safari sheet, from the page and from a new window, and the app stays in front; a
/// script that sends the page to another site does nothing at all. The Safari sheet is found by its identifier
/// (`SafariSheet.accessibilityIdentifier`): the system draws Safari from its own process, so on iOS 26 and later
/// XCUITest still reads the page's buttons under the sheet as tappable.
final class StudioPanelTests: XCTestCase {
    /// How long the page and the alerts it raises may take: the page runs in WebKit's own process, which a busy CI
    /// simulator can leave seconds behind. A wait ends as soon as what it waits for shows.
    private static let pageWait: TimeInterval = 15
    /// The first alert after a launch. The page has asked and waits for it, but on a slow CI simulator iOS has taken from
    /// 6 to over 15 seconds to bring it up; every later one shows within 2.
    private static let firstPanelWait: TimeInterval = 90
    @MainActor
    func testAlertConfirmAndPromptAnswersReachThePage() throws {
        let app = try launchStudioTestPage()

        app.webViews.buttons["Show alert"].tap()
        let alert = app.alerts["Saved to your comic."]
        XCTAssertTrue(alert.waitForExistence(timeout: Self.firstPanelWait), "alert() must show a native alert.")
        alert.buttons["OK"].tap()
        XCTAssertTrue(app.webViews.staticTexts["alert: done"].waitForExistence(timeout: Self.pageWait))

        app.webViews.buttons["Ask confirm"].tap()
        let confirm = app.alerts["Delete this page?"]
        XCTAssertTrue(confirm.waitForExistence(timeout: Self.pageWait), "confirm() must show a native alert.")
        confirm.buttons["OK"].tap()
        XCTAssertTrue(app.webViews.staticTexts["confirm: yes"].waitForExistence(timeout: Self.pageWait))

        app.webViews.buttons["Ask confirm"].tap()
        XCTAssertTrue(confirm.waitForExistence(timeout: Self.pageWait))
        confirm.buttons["Cancel"].tap()
        XCTAssertTrue(app.webViews.staticTexts["confirm: no"].waitForExistence(timeout: Self.pageWait))

        app.webViews.buttons["Ask prompt"].tap()
        let prompt = app.alerts["Name this comic"]
        XCTAssertTrue(prompt.waitForExistence(timeout: Self.pageWait),
                      "prompt() must show a native alert with a field.")
        let field = prompt.textFields.firstMatch
        XCTAssertEqual(field.value as? String, "Harbor", "The field starts with the page's default text.")
        field.tap()
        field.typeText(" Lantern")
        prompt.buttons["OK"].tap()
        XCTAssertTrue(app.webViews.staticTexts["prompt: Harbor Lantern"].waitForExistence(timeout: Self.pageWait))

        app.webViews.buttons["Ask prompt"].tap()
        XCTAssertTrue(prompt.waitForExistence(timeout: Self.pageWait))
        prompt.buttons["Cancel"].tap()
        XCTAssertTrue(app.webViews.staticTexts["prompt: cancelled"].waitForExistence(timeout: Self.pageWait))
    }

    /// Before, confirm() answered Cancel whenever anything was presented over the app's root.
    @MainActor
    func testConfirmInsideASheetReachesThePage() throws {
        let app = try launchStudioTestPage(inSheet: true)

        app.webViews.buttons["Ask confirm"].tap()
        let confirm = app.alerts["Delete this page?"]
        XCTAssertTrue(confirm.waitForExistence(timeout: Self.firstPanelWait),
                      "confirm() in a sheet must still ask.")
        confirm.buttons["OK"].tap()
        XCTAssertTrue(app.webViews.staticTexts["confirm: yes"].waitForExistence(timeout: Self.pageWait))
    }

    @MainActor
    func testMailLinkLeavesThePageInPlace() throws {
        let app = try launchStudioTestPage()

        app.webViews.links["Ask for a top-up"].tap()
        // Mail opens outside the app; a simulator has none, so nothing opens. The page neither moves nor fails.
        XCTAssertFalse(app.alerts.firstMatch.waitForExistence(timeout: 2), "mailto: must not ask anything in the app.")
        XCTAssertEqual(app.state, .runningForeground)
        XCTAssertTrue(app.webViews.staticTexts["Ready"].exists, "The page must stay where it was.")
        XCTAssertFalse(safariSheet(in: app).waitForExistence(timeout: 2), "No sheet may cover the page.")
    }

    @MainActor
    func testOtherSitesOpenInAnInAppSafariSheet() throws {
        let app = try launchStudioTestPage()
        let sheet = safariSheet(in: app)

        for link in ["Read the guide", "Open the guide in a new window"] {
            app.webViews.links[link].tap()
            // Safari's own process can take several seconds to start on a CI simulator.
            XCTAssertTrue(sheet.waitForExistence(timeout: 15),
                          "\(link): another site must open in a sheet over the page. Accessibility tree:\n"
                              + app.debugDescription)
            XCTAssertEqual(app.state, .runningForeground, "\(link): another site must not leave the app.")
            XCTAssertFalse(app.alerts.firstMatch.exists, "\(link): no \"Open …?\" confirmation.")
            closeSafariSheet(app)
            XCTAssertTrue(waitUntilGone(sheet, timeout: Self.pageWait),
                          "\(link): Done must close the sheet. Accessibility tree:\n" + app.debugDescription)
            XCTAssertTrue(app.webViews.staticTexts["Ready"].waitForExistence(timeout: Self.pageWait),
                          "\(link): the page must stay where it was.")
        }
    }

    /// Only a tap leaves the page: `location.replace` to another site opens no sheet, leaves nothing and moves nothing.
    @MainActor
    func testAScriptCannotSendThePageToAnotherSite() throws {
        let app = try launchStudioTestPage()

        app.webViews.buttons["Leave by script"].tap()
        XCTAssertFalse(safariSheet(in: app).waitForExistence(timeout: 3),
                       "A script's move to another site must not open a sheet over the page.")
        XCTAssertEqual(app.state, .runningForeground, "A script's move to another site must not leave the app.")
        XCTAssertFalse(app.alerts.firstMatch.exists, "No \"Open …?\" confirmation.")
        XCTAssertTrue(app.webViews.staticTexts["Ready"].exists, "The page must stay where it was.")
    }

    @MainActor
    private func launchStudioTestPage(inSheet: Bool = false) throws -> XCUIApplication {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .portrait
        let fixture = try XCTUnwrap(Bundle(for: StudioPanelTests.self).url(forResource: "studio-fixture",
                                                                           withExtension: "html"))
        let app = XCUIApplication()
        // The workspace opens from the Library, which would otherwise ask production for its comics.
        app.launchEnvironment["COMIC_UI_TEST_SCENARIO"] = UITestLaunch.offlineScenario
        app.launchEnvironment["COMIC_UI_TEST_STUDIO_PAGE"] = try String(contentsOf: fixture, encoding: .utf8)
        if inSheet {
            app.launchEnvironment["COMIC_UI_TEST_STUDIO_SHEET"] = "1"
        }
        app.launch()
        app.openStudioWorkspace()
        // The page reads Ready once its script has given every button its answer; a tap before that does nothing,
        // which a slow simulator showed as an alert that never came.
        XCTAssertTrue(app.webViews.staticTexts["Ready"].waitForExistence(timeout: 30),
                      "The studio test page did not load. Accessibility tree:\n" + app.debugDescription)
        return app
    }

    /// The Safari sheet (`SafariSheet.accessibilityIdentifier`), of whatever element type the system reports it as.
    @MainActor
    private func safariSheet(in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: "safariSheet").firstMatch
    }

    /// Whether `element` has gone within `timeout` seconds.
    @MainActor
    private func waitUntilGone(_ element: XCUIElement, timeout: TimeInterval) -> Bool {
        let gone = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: element)
        return XCTWaiter().wait(for: [gone], timeout: timeout) == .completed
    }

    /// The Safari sheet's Done button; when a system version shows it differently, a drag down from the sheet's top
    /// edge closes the sheet the same way.
    @MainActor
    private func closeSafariSheet(_ app: XCUIApplication) {
        let done = app.buttons["Done"]
        if done.waitForExistence(timeout: 5) {
            done.tap()
            return
        }
        // Kept with the results, to name the button on the system versions that show it differently.
        let tree = XCTAttachment(string: app.debugDescription)
        tree.name = "Accessibility tree with the Safari sheet up"
        tree.lifetime = .keepAlways
        add(tree)
        let top = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.1))
        top.press(forDuration: 0.2, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.95)))
    }
}
