import XCTest

/// The Library's Open shared link form (`library.toolbar.openShared`, ⌘⇧O): it validates what is typed, closes, opens
/// again empty, has the system's Paste button, and the three tabs keep the Library as it was. The Library reads a scripted catalog, never the network.
final class SharedComicLinkTests: XCTestCase {
    @MainActor
    func testLibrarySharedLinkValidationDismissalAndTabNavigation() throws {
        continueAfterFailure = false
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try libraryScenario()])

        let libraryTab = app.tab("Library")
        XCTAssertTrue(libraryTab.waitToExist(timeout: 15))
        libraryTab.tap()

        let openLink = app.buttons["library.toolbar.openShared"]
        XCTAssertTrue(openLink.waitToExist(timeout: 15))
        openLink.tap()

        let fields = app.textFields.matching(identifier: "sharedLink.input")
        let field = fields.first
        XCTAssertTrue(field.waitToExist(timeout: 15))
        XCTAssertEqual(fields.count, 1)
        let preview = app.buttons["sharedLink.preview"]
        XCTAssertTrue(preview.exists)
        XCTAssertFalse(preview.isEnabled)
        // The system draws it, so it is looked for by its name. It is not tapped: the clipboard is the simulator's own,
        // and with nothing on it the button is dim.
        let paste = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Paste")).first
        XCTAssertTrue(paste.waitToExist(timeout: 15), "The form should have the system's Paste button.")
        attachDesignScreenshot(app, named: "shared-link-form")

        field.tapToType()
        field.typeText("not-a-comic")
        let validation = app.staticTexts["sharedLink.validation"]
        XCTAssertTrue(validation.waitToExist(timeout: 15))
        XCTAssertFalse(validation.label.isEmpty)
        XCTAssertFalse(preview.isEnabled)

        app.buttons["sharedLink.close"].tap()
        waitForDismissal(of: field)
        XCTAssertTrue(openLink.isHittable)
        openLink.tap()
        XCTAssertTrue(field.waitToExist(timeout: 15))
        XCTAssertEqual(fields.count, 1)
        XCTAssertFalse(validation.exists)
        XCTAssertFalse(preview.isEnabled)
        app.buttons["sharedLink.close"].tap()
        waitForDismissal(of: field)

        let myComicsTab = app.tab("My comics")
        myComicsTab.tap()
        XCTAssertTrue(isShown(myComicsTab))
        let searchTab = app.tab("Search")
        searchTab.tap()
        XCTAssertTrue(app.searchFields.first.waitToExist(timeout: 15), "The Search tab shows its field.")
        libraryTab.tap()
        XCTAssertTrue(openLink.waitToExist(timeout: 15))
        XCTAssertTrue(openLink.isHittable)
    }
}
