import XCTest

/// Open shared link on iPad: a sheet over the Library with the same form as on iPhone. The comic comes in its place, and
/// closing the comic leaves the Library.
final class SharedLinkiPadTests: XCTestCase {
    @MainActor
    func testTheFormIsASheetAndTheComicComesInItsPlace() throws {
        continueAfterFailure = false
        let bundle = Bundle(for: SharedLinkiPadTests.self)
        let book = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "json"))
        let page = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "webp"))
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try libraryScenario(),
            "COMIC_UI_TEST_PUBLICATION": try String(contentsOf: book, encoding: .utf8),
            "COMIC_UI_TEST_ARTWORK": try Data(contentsOf: page).base64EncodedString()
        ])
        let library = app.tab("Library")
        XCTAssertTrue(library.waitToExist(timeout: 15))
        library.tap()
        let openLink = app.buttons["library.toolbar.openShared"]
        XCTAssertTrue(waitUntil(openLink, isHittable: true))
        openLink.tap()
        let field = app.textFields["sharedLink.input"]
        XCTAssertTrue(field.waitToExist(timeout: 15))
        XCTAssertLessThan(app.navigationBars["Open shared link"].frame.width, app.frame.width - 100,
                          "It is a sheet, with the Library around it.")
        attachDesignScreenshot(app, named: "ipad-shared-link-form")

        field.tapToType()
        field.typeText(SeriesScript.link("DSOriginalBird001"))
        let open = app.buttons["sharedLink.preview"]
        XCTAssertTrue(waitUntil(open, isHittable: true))
        XCTAssertEqual(open.label, "Open comic")
        open.tap()
        assertReaderTitle("The Weaver and the Seventh Parrot", in: app, timeout: 30)
        waitForDismissal(of: field)
        let close = app.buttons["sharedLink.close"]
        XCTAssertTrue(waitUntil(close, isHittable: true))
        close.tap()
        waitForDismissal(of: close)
        XCTAssertTrue(waitUntil(openLink, isHittable: true), "The form does not come back.")
    }
}
