import XCTest

/// The camera for the Studio's page (docs/ios/README.md § 3.1): with room for more than one picture it offers a photo or a
/// scan, hands the pages of a book over in their order, says which ones there is no room for and keeps them until the
/// page has them; with room for one it asks nothing. A simulator has no camera, so `COMIC_UI_TEST_CAMERA_PAGES` puts one
/// with invented drawings in its place (`Workspace/StudioCameraStandIn.swift`). The studio is
/// `studio-camera-fixture.html`, loaded at the comics origin without the network.
final class StudioCameraTests: XCTestCase {
    private static let pageWait: TimeInterval = 30

    @MainActor
    func testABookIsScannedInOneGo() throws {
        let app = try launchCameraPage(scannedPages: 5)
        app.webViews.buttons["Ask for three pictures"].tap()
        let scan = app.buttons["Scan pages"]
        XCTAssertTrue(scan.waitToExist(timeout: Self.pageWait), "Room for three pictures offers a scan.")
        XCTAssertTrue(app.buttons["Take a photo"].exists, "A single photo stays on offer.")
        attachDesignScreenshot(app, named: "studio-camera-menu")
        scan.tap()

        let save = app.buttons["standInScanner.save"]
        XCTAssertTrue(save.waitToExist(timeout: Self.pageWait), "Scan pages opens the document camera.")
        save.tap()
        let leftOut = app.alerts["Up to 3 pages at a time"]
        XCTAssertTrue(leftOut.waitToExist(timeout: Self.pageWait), "Two of the five pages have no room, in words.")
        leftOut.buttons["OK"].tap()

        XCTAssertTrue(app.webViews.staticTexts["Answer: success, pictures: 3"].waitToExist(timeout: Self.pageWait),
                      app.debugDescription)
        for page in ["Page 1.jpg red 1536 by 2048", "Page 2.jpg green 1536 by 2048", "Page 3.jpg blue 1536 by 2048"] {
            XCTAssertTrue(app.webViews.staticTexts[page].exists, "\(page) is missing.\n" + app.debugDescription)
        }

        app.webViews.buttons["Start again"].tap()
        XCTAssertTrue(app.webViews.staticTexts["Bridge 2, waiting: 3"].waitToExist(timeout: Self.pageWait),
                      "A page that starts over is offered the pages again.")
        app.webViews.buttons["Store the pictures"].tap()
        XCTAssertTrue(app.webViews.staticTexts["Stored"].waitToExist(timeout: Self.pageWait))
        app.webViews.buttons["Start again"].tap()
        XCTAssertTrue(app.webViews.staticTexts["Bridge 2, waiting: 0"].waitToExist(timeout: Self.pageWait),
                      "Pages the Studio has stored are not offered again.")
    }

    @MainActor
    func testOnePictureAsksNothingAndACancelledScanAddsNothing() throws {
        let app = try launchCameraPage(scannedPages: 2)
        app.webViews.buttons["Ask for one picture"].tap()
        XCTAssertTrue(app.webViews.staticTexts["Answer: success, pictures: 1"].waitToExist(timeout: Self.pageWait),
                      "With room for one picture the camera opens at once.\n" + app.debugDescription)
        XCTAssertTrue(app.webViews.staticTexts["Photo 1.jpg red 1536 by 2048"].exists, app.debugDescription)

        app.webViews.buttons["Ask for three pictures"].tap()
        let scan = app.buttons["Scan pages"]
        XCTAssertTrue(scan.waitToExist(timeout: Self.pageWait))
        scan.tap()
        let cancel = app.buttons["standInScanner.cancel"]
        XCTAssertTrue(cancel.waitToExist(timeout: Self.pageWait))
        cancel.tap()
        XCTAssertTrue(app.webViews.staticTexts["Answer: cancelled, pictures: 0"].waitToExist(timeout: Self.pageWait),
                      "A cancelled scan ends the request.\n" + app.debugDescription)
    }

    @MainActor
    private func launchCameraPage(scannedPages: Int) throws -> XCUIApplication {
        continueAfterFailure = false
        let fixture = try XCTUnwrap(Bundle(for: StudioCameraTests.self).url(forResource: "studio-camera-fixture",
                                                                            withExtension: "html"))
        let app = launchApp(environment: [
            "COMIC_UI_TEST_STUDIO_PAGE": try String(contentsOf: fixture, encoding: .utf8),
            "COMIC_UI_TEST_CAMERA_PAGES": String(scannedPages),
            AccountScenario.accountKey: "signedIn"
        ])
        app.openStudioWorkspace()
        XCTAssertTrue(app.webViews.staticTexts["Bridge 2, waiting: 0"].waitToExist(timeout: Self.pageWait),
                      "The page and the app did not agree on the bridge. Accessibility tree:\n" + app.debugDescription)
        return app
    }
}
