import XCTest

/// Reads the live public catalog over the network, so it runs only in the nightly job, never as a pull-request gate
/// (the `LiveTests` suffix; see scripts/ui_plan.py).
final class LibraryLiveTests: XCTestCase {
    @MainActor
    func testPublicLibraryFeaturedCover() throws {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .portrait
        let app = XCUIApplication()
        app.launch()
        let library = app.tabBars.buttons["Library"]
        XCTAssertTrue(library.waitForExistence(timeout: 15))
        library.tap()
        let feature = app.buttons["library.featured"]
        XCTAssertTrue(feature.waitForExistence(timeout: 30), "The Library opens with a featured Studio Original.")
        XCTAssertTrue(feature.isHittable)
        // The featured Original comes with the app. Members' comics never do, so their shelf shows that the catalog
        // answered; the Originals are read before them, and an empty answer would take their shelf away.
        XCTAssertTrue(app.staticTexts["New comics"].waitForExistence(timeout: 30), "The public catalog must answer.")
        XCTAssertTrue(app.staticTexts["Studio Originals"].exists)
        XCTAssertFalse(app.staticTexts["Studio Originals couldn’t load."].exists)
        XCTAssertFalse(app.staticTexts["Community comics couldn’t load."].exists)
        XCTAssertFalse(app.descendants(matching: .any)["library.offline"].exists)
        attachDesignScreenshot(app, named: "public-library")
    }
}
