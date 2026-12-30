import XCTest

/// The camera for the Studio's page (docs/ios/README.md § 3.1): with room for more than one picture it offers a photo or a
/// scan, hands the pages of a book over in their order and keeps them until the page has them. Pages there is no room for
/// stay on the device and are offered first the next time. With room for one it asks nothing. A simulator has no camera,
/// so `COMIC_UI_TEST_CAMERA_PAGES` puts one with invented drawings in its place (`Workspace/StudioCameraStandIn.swift`).
/// The studio is `studio-camera-fixture.html`, loaded at the comics origin without the network.
final class StudioCameraTests: XCTestCase {
    private static let pageWait: TimeInterval = 30

    @MainActor
    func testABookIsScannedInOneGo() throws {
        addTeardownBlock { @MainActor in XCUIDevice.shared.appearance = .light }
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
        let rest = app.alerts["Up to 3 pages at a time"]
        XCTAssertTrue(rest.waitToExist(timeout: Self.pageWait), "Two of the five pages have no room, in words.")
        XCTAssertTrue(rest.staticTexts["Pages 4 and 5 are kept on this device for a day. "
            + "Next time you add pages, choose them first."].exists, app.debugDescription)
        attachDesignScreenshot(app, named: "studio-scan-kept")
        rest.buttons["OK"].tap()
        assertGiven(["Page 1.jpg red", "Page 2.jpg green", "Page 3.jpg blue"], in: app)

        app.webViews.buttons["Start again"].tap()
        XCTAssertTrue(app.webViews.staticTexts["Bridge 2, waiting: 3"].waitToExist(timeout: Self.pageWait),
                      "A page that starts over is offered the pages it was given again, and is not told of the other two.")
        store(in: app)

        // The next time, the two that were kept come first, and need no camera.
        app.webViews.buttons["Ask for three pictures"].tap()
        let add = app.buttons["Add the 2 pages you scanned"]
        XCTAssertTrue(add.waitToExist(timeout: Self.pageWait), app.debugDescription)
        XCTAssertLessThan(add.frame.minY, app.buttons["Take a photo"].frame.minY, "They are offered first.")
        XCTAssertTrue(app.buttons["Scan pages"].exists)
        XCUIDevice.shared.appearance = .dark
        attachDesignScreenshot(app, named: "studio-camera-menu-kept-dark")
        XCUIDevice.shared.appearance = .light
        add.tap()
        assertGiven(["Page 4.jpg red", "Page 5.jpg green"], in: app)
        store(in: app)

        app.webViews.buttons["Ask for three pictures"].tap()
        XCTAssertTrue(app.buttons["Take a photo"].waitToExist(timeout: Self.pageWait))
        XCTAssertFalse(add.exists, "Pages the Studio has stored are not offered again.")
    }

    @MainActor
    func testOnePictureAsksNothingAndACancelledScanAddsNothing() throws {
        let app = try launchCameraPage(scannedPages: 2, arguments: UITestLaunch.largestTextArguments)
        app.webViews.buttons["Ask for one picture"].tap()
        XCTAssertTrue(app.webViews.staticTexts["Answer: success, pictures: 1"].waitToExist(timeout: Self.pageWait),
                      "With room for one picture the camera opens at once.\n" + app.debugDescription)
        XCTAssertTrue(app.webViews.staticTexts["Photo 1.jpg red 1536 by 2048"].exists, app.debugDescription)

        app.webViews.buttons["Ask for three pictures"].tap()
        let scan = app.buttons["Scan pages"]
        XCTAssertTrue(scan.waitToExist(timeout: Self.pageWait))
        XCTAssertFalse(app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Add ")).first.exists,
                       "No page waits.")
        attachDesignScreenshot(app, named: "studio-camera-menu-ax5")
        scan.tap()
        let cancel = app.buttons["standInScanner.cancel"]
        XCTAssertTrue(cancel.waitToExist(timeout: Self.pageWait))
        cancel.tap()
        XCTAssertTrue(app.webViews.staticTexts["Answer: cancelled, pictures: 0"].waitToExist(timeout: Self.pageWait),
                      "A cancelled scan ends the request.\n" + app.debugDescription)
    }

    /// The pictures the page was given, by name and colour, in this order.
    @MainActor
    private func assertGiven(_ pictures: [String], in app: XCUIApplication,
                             file: StaticString = #filePath, line: UInt = #line) {
        let answer = app.webViews.staticTexts["Answer: success, pictures: \(pictures.count)"]
        XCTAssertTrue(answer.waitToExist(timeout: Self.pageWait), app.debugDescription, file: file, line: line)
        let given = pictures.map { app.webViews.staticTexts[$0 + " 1536 by 2048"] }
        for (name, picture) in zip(pictures, given) {
            XCTAssertTrue(picture.exists, "\(name) is missing.\n" + app.debugDescription, file: file, line: line)
        }
        let places = given.map(\.frame.minY)
        XCTAssertEqual(places, places.sorted(), "They come in their order.", file: file, line: line)
    }

    /// The page says that it has them, and a new start is offered nothing.
    @MainActor
    private func store(in app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        app.webViews.buttons["Store the pictures"].tap()
        XCTAssertTrue(app.webViews.staticTexts["Stored"].waitToExist(timeout: Self.pageWait), file: file, line: line)
        app.webViews.buttons["Start again"].tap()
        XCTAssertTrue(app.webViews.staticTexts["Bridge 2, waiting: 0"].waitToExist(timeout: Self.pageWait),
                      "Pages the Studio has stored are not offered again.", file: file, line: line)
    }

    @MainActor
    private func launchCameraPage(scannedPages: Int, arguments: [String] = []) throws -> XCUIApplication {
        continueAfterFailure = false
        let fixture = try XCTUnwrap(Bundle(for: StudioCameraTests.self).url(forResource: "studio-camera-fixture",
                                                                            withExtension: "html"))
        let app = launchApp(environment: [
            "COMIC_UI_TEST_STUDIO_PAGE": try String(contentsOf: fixture, encoding: .utf8),
            "COMIC_UI_TEST_CAMERA_PAGES": String(scannedPages),
            AccountScenario.accountKey: "signedIn"
        ], arguments: arguments)
        app.openStudioWorkspace()
        XCTAssertTrue(app.webViews.staticTexts["Bridge 2, waiting: 0"].waitToExist(timeout: Self.pageWait),
                      "The page and the app did not agree on the bridge. Accessibility tree:\n" + app.debugDescription)
        return app
    }
}
