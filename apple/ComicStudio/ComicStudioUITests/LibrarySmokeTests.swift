import XCTest

/// The Library from a scripted catalog, with no network: the app answers the Studio Originals and community reads from
/// LibraryOriginalsScenario.json (COMIC_UI_TEST_SCENARIO, Debug simulator builds only). ComicCatalogTests checks the
/// same scenario against the catalog client on Linux, so a failure here is the UI's. Runs on every iPhone lane.
final class LibrarySmokeTests: XCTestCase {
    @MainActor
    func testScriptedLibraryShowsTheFeaturedOriginal() throws {
        continueAfterFailure = false
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try libraryScenario()])

        let library = app.tab("Library")
        XCTAssertTrue(library.waitToExist(timeout: 15))
        library.tap()
        let feature = app.buttons["library.featured"]
        XCTAssertTrue(feature.waitToExist(timeout: 15), "The scripted catalog must show its first Original as featured.")
        XCTAssertTrue(feature.isHittable)
        XCTAssertEqual(feature.label, "Read West of the Glass Hills")
        XCTAssertFalse(app.staticTexts["Studio Originals couldn’t load."].exists)
        XCTAssertFalse(app.staticTexts["Community comics couldn’t load."].exists)
        attachDesignScreenshot(app, named: "public-library")
    }

    @MainActor
    func testTheNextDayHasAnotherOriginalOnAStage() throws {
        continueAfterFailure = false
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try libraryScenario(), UITestLaunch.dayKey: "1"])
        let feature = app.buttons["library.featured"]
        XCTAssertTrue(feature.waitToExist(timeout: 30))
        XCTAssertTrue(comesTrue(within: 15) { feature.label == "Read The Weaver and the Seventh Parrot" }, feature.label)
        XCTAssertTrue(waitUntil(feature, isHittable: true), "Read shows without scrolling under a portrait cover too.")
        XCTAssertTrue(app.buttons["library.comic.DSOriginalWest001"].waitToExist(timeout: 15), "Yesterday's is on its shelf again.")
        XCTAssertFalse(app.buttons["library.comic.DSOriginalBird001"].exists, "Today's is not on the shelf as well.")
        attachDesignScreenshot(app, named: "library-portrait-original")
    }
}
