import XCTest

final class SharedComicLinkTests: XCTestCase {
    @MainActor
    func testLibrarySharedLinkValidationDismissalAndTabNavigation() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launch()

        let libraryTab = app.tabBars.buttons["Library"]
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

        let studioTab = app.tabBars.buttons["Studio"]
        studioTab.tap()
        XCTAssertTrue(studioTab.isSelected)
        let myComicsTab = app.tabBars.buttons["My comics"]
        myComicsTab.tap()
        XCTAssertTrue(myComicsTab.isSelected)
        libraryTab.tap()
        XCTAssertTrue(openLink.waitForExistence(timeout: 5))
        XCTAssertTrue(openLink.isHittable)
    }

    @MainActor
    private func waitForDismissal(of element: XCUIElement) {
        let dismissed = expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: element)
        wait(for: [dismissed], timeout: 5)
    }
}
