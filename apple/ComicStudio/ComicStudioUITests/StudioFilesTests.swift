import XCTest

/// Files that come out of the Studio (EXPERIENCE.md § 6.1): what the page asks to save opens in the system's share sheet
/// under its own name, one file after another, and the page stays where it was; a file that cannot be saved says so. The
/// studio is `studio-files-fixture.html`, loaded at the comics origin without the network.
final class StudioFilesTests: XCTestCase {
    private static let pageWait: TimeInterval = 30

    @MainActor
    func testAFileOpensTheShareSheetAndThePageStaysWhereItWas() throws {
        let app = try launchFilesPage()
        app.webViews.buttons["Save the book"].tap()
        let book = sheet(for: "The Lantern Thief.pdf", in: app)
        XCTAssertTrue(book.waitToExist(timeout: Self.pageWait), "A PDF made in the page opens the share sheet.\n"
            + app.debugDescription)
        attachDesignScreenshot(app, named: "studio-file-sheet")
        close(book, in: app)
        XCTAssertTrue(app.webViews.staticTexts["Asked for: 1"].waitToExist(timeout: Self.pageWait),
                      "The page is as it was.\n" + app.debugDescription)

        app.webViews.buttons["Save the picture"].tap()
        let picture = sheet(for: "The Lantern Thief QR.png", in: app)
        XCTAssertTrue(picture.waitToExist(timeout: Self.pageWait), "So does a picture written into its link.\n"
            + app.debugDescription)
        close(picture, in: app)

        app.webViews.buttons["Save two pages"].tap()
        let first = sheet(for: "Page 1.pdf", in: app)
        let second = sheet(for: "Page 2.pdf", in: app)
        XCTAssertTrue(first.waitToExist(timeout: Self.pageWait), app.debugDescription)
        XCTAssertFalse(second.exists, "One file at a time.")
        close(first, in: app)
        XCTAssertTrue(second.waitToExist(timeout: Self.pageWait), "The second file comes after the first.\n"
            + app.debugDescription)
        close(second, in: app)
        XCTAssertTrue(app.webViews.staticTexts["Asked for: 3"].waitToExist(timeout: Self.pageWait))
        XCTAssertTrue(app.buttons["workspace.close"].exists, "The workspace stays.")
    }

    @MainActor
    func testAFileThatCannotBeSavedSaysSo() throws {
        let app = try launchFilesPage()
        app.webViews.buttons["Save what is gone"].tap()
        let alert = app.alerts["Couldn’t save that file."]
        XCTAssertTrue(alert.waitToExist(timeout: Self.pageWait), app.debugDescription)
        XCTAssertTrue(alert.staticTexts["Try again."].exists)
        alert.buttons["OK"].tap()
        waitForDismissal(of: alert)
        XCTAssertTrue(app.webViews.staticTexts["Asked for: 1"].waitToExist(timeout: Self.pageWait))
    }

    @MainActor
    private func launchFilesPage() throws -> XCUIApplication {
        continueAfterFailure = false
        let fixture = try XCTUnwrap(Bundle(for: StudioFilesTests.self).url(forResource: "studio-files-fixture",
                                                                           withExtension: "html"))
        let app = launchApp(environment: [
            "COMIC_UI_TEST_STUDIO_PAGE": try String(contentsOf: fixture, encoding: .utf8),
            AccountScenario.accountKey: "signedIn"
        ])
        app.openStudioWorkspace()
        XCTAssertTrue(app.webViews.staticTexts["Asked for: 0"].waitToExist(timeout: Self.pageWait),
                      "The studio test page did not load. Accessibility tree:\n" + app.debugDescription)
        return app
    }

    /// The share sheet that offers this file (`StudioShareSheet`), of whatever element type the system reports it as.
    @MainActor
    private func sheet(for name: String, in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: "studio.file." + name).first
    }

    /// The share sheet's own Close, or a drag down from its top edge where a system version has none.
    @MainActor
    private func close(_ sheet: XCUIElement, in app: XCUIApplication) {
        let button = app.buttons["Close"]
        if button.waitToExist(timeout: 5) {
            button.tap()
            if comesTrue(within: 10, { !sheet.exists }) { return }
        }
        let bottom = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.98))
        sheet.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.02)).press(forDuration: 0.2, thenDragTo: bottom)
        waitForDismissal(of: sheet)
    }
}
