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
        XCTAssertTrue(library.waitForExistence(timeout: 10))
        library.tap()
        let feature = app.buttons["library.featured"]
        XCTAssertTrue(feature.waitForExistence(timeout: 30), "The public catalog must load a featured Studio Original.")
        XCTAssertTrue(feature.isHittable)
        attachDesignScreenshot(app, named: "public-library")
    }
}
