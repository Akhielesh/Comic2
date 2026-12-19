import XCTest

/// The Library's Open shared link form (`library.toolbar.openShared`, ⌘⇧O): it validates what is typed, closes, opens
/// again empty, and the three tabs keep the Library as it was. The Library reads a scripted catalog, never the network.
final class SharedComicLinkTests: XCTestCase {
    @MainActor
    func testLibrarySharedLinkValidationDismissalAndTabNavigation() throws {
        continueAfterFailure = false
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try libraryScenario()])

        let libraryTab = app.tab("Library")
        XCTAssertTrue(libraryTab.waitForExistence(timeout: 15))
        libraryTab.tap()

        let openLink = app.buttons["library.toolbar.openShared"]
        XCTAssertTrue(openLink.waitForExistence(timeout: 5))
        openLink.tap()

        let fields = app.textFields.matching(identifier: "sharedLink.input")
        let field = fields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        XCTAssertEqual(fields.count, 1)
        let preview = app.buttons["sharedLink.preview"]
        XCTAssertTrue(preview.exists)
        XCTAssertFalse(preview.isEnabled)

        field.tap()
        field.typeText("not-a-comic")
        let validation = app.staticTexts["sharedLink.validation"]
        XCTAssertTrue(validation.waitForExistence(timeout: 5))
        XCTAssertFalse(validation.label.isEmpty)
        XCTAssertFalse(preview.isEnabled)

        app.buttons["sharedLink.close"].tap()
        waitForDismissal(of: field)
        XCTAssertTrue(openLink.isHittable)
        openLink.tap()
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        XCTAssertEqual(fields.count, 1)
        XCTAssertFalse(validation.exists)
        XCTAssertFalse(preview.isEnabled)
        app.buttons["sharedLink.close"].tap()
        waitForDismissal(of: field)

        let myComicsTab = app.tab("My comics")
        myComicsTab.tap()
        XCTAssertTrue(myComicsTab.isSelected)
        let searchTab = app.tab("Search")
        searchTab.tap()
        XCTAssertTrue(app.searchFields.firstMatch.waitForExistence(timeout: 5), "The Search tab shows its field.")
        libraryTab.tap()
        XCTAssertTrue(openLink.waitForExistence(timeout: 5))
        XCTAssertTrue(openLink.isHittable)
    }
}
