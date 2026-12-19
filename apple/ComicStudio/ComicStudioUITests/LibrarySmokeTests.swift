import XCTest

/// The Library from a scripted catalog, with no network: the app answers the Studio Originals and community reads from
/// LibraryOriginalsScenario.json (COMIC_UI_TEST_SCENARIO, Debug simulator builds only). ComicCatalogTests checks the
/// same scenario against the catalog client on Linux, so a failure here is the UI's. Runs on every iPhone lane.
final class LibrarySmokeTests: XCTestCase {
    @MainActor
    func testScriptedLibraryShowsTheFeaturedOriginal() throws {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .portrait
        let bundle = Bundle(for: LibrarySmokeTests.self)
        let scenario = try XCTUnwrap(bundle.url(forResource: "LibraryOriginalsScenario", withExtension: "json"))
        let app = XCUIApplication()
        app.launchEnvironment["COMIC_UI_TEST_SCENARIO"] = try String(contentsOf: scenario, encoding: .utf8)
        app.launch()

        let library = app.tabBars.buttons["Library"]
        XCTAssertTrue(library.waitForExistence(timeout: 15))
        library.tap()
        let feature = app.buttons["library.featured"]
        XCTAssertTrue(feature.waitForExistence(timeout: 10), "The scripted catalog must show its first Original as featured.")
        XCTAssertTrue(feature.isHittable)
        XCTAssertEqual(feature.label, "Read West of the Glass Hills")
        XCTAssertFalse(app.staticTexts["Studio Originals couldn’t load."].exists)
        XCTAssertFalse(app.staticTexts["Community comics couldn’t load."].exists)
        attachDesignScreenshot(app, named: "public-library")
    }
}
