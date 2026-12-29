import XCTest

/// Reads the live public catalog over the network, so it runs only in the nightly job, never as a pull-request gate
/// (the `LiveTests` suffix; see scripts/ui_plan.py).
final class LibraryLiveTests: XCTestCase {
    @MainActor
    func testPublicLibraryFeaturedCover() throws {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .portrait
        let app = XCUIApplication()
        // As after its first runs: the card for new people moves Read down, on some iPhones under the tab bar.
        app.launchArguments += ["-ComicStudio.firstRunCard.isOver", "YES"]
        startApp(app)
        let library = app.tabBars.buttons["Library"]
        XCTAssertTrue(library.waitToExist(timeout: 15))
        library.tap()
        let feature = app.buttons["library.featured"]
        XCTAssertTrue(feature.waitToExist(timeout: 30), "The Library opens with a featured Studio Original.")
        XCTAssertTrue(feature.isHittable)
        // The featured Original comes with the app. Members' comics never do, so their shelf shows that the catalog
        // answered; the Originals are read before them, and an empty answer would take their shelf away.
        XCTAssertTrue(app.staticTexts["New comics"].waitToExist(timeout: 30), "The public catalog must answer.")
        XCTAssertTrue(app.staticTexts["Studio Originals"].exists)
        XCTAssertFalse(app.staticTexts["Studio Originals couldn’t load."].exists)
        XCTAssertFalse(app.staticTexts["Community comics couldn’t load."].exists)
        XCTAssertFalse(app.descendants(matching: .any)["library.offline"].exists)
        attachDesignScreenshot(app, named: "public-library")
    }

    /// How long a cold launch takes to its first frame, for the nightly report. It fails on no number, because one Mac is
    /// not as fast as another.
    @MainActor
    func testHowLongALaunchTakes() {
        XCUIDevice.shared.orientation = .portrait
        let options = XCTMeasureOptions()
        options.iterationCount = 3
        measure(metrics: [XCTApplicationLaunchMetric()], options: options) {
            startApp(XCUIApplication())
        }
    }
}
