import XCTest

final class LocalStudioTests: XCTestCase {
    @MainActor
    func testSaveAndReopenComicAfterRelaunch() throws {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .portrait
        let app = XCUIApplication()
        app.launch()
        let onDevice = app.tabBars.buttons["On device"]
        XCTAssertTrue(onDevice.waitForExistence(timeout: 10))
        onDevice.tap()

        XCTAssertTrue(app.buttons["localLibrary.create"].waitForExistence(timeout: 5))
        let name = "Paper Harbor"
        let newestCopy = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name + ",")).firstMatch
        let priorID = newestCopy.exists ? newestCopy.identifier : nil
        app.tabBars.buttons["Library"].tap()
        let create = app.buttons["library.create"]
        XCTAssertTrue(create.waitForExistence(timeout: 5))
        create.tap()
        let title = app.textFields["localEditor.title"]
        XCTAssertTrue(title.waitForExistence(timeout: 5))
        let originalTitle = try XCTUnwrap(title.value as? String)
        title.tap()
        app.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: originalTitle.count) + name + "\n")
        XCTAssertEqual(title.value as? String, name)

        let caption = app.descendants(matching: .any).matching(identifier: "localEditor.caption").firstMatch
        revealCaption(caption, in: app)
        caption.tap()
        let line = "The harbor lights blinked twice."
        app.typeText(line)
        app.buttons["localEditor.save"].tap()
        XCTAssertTrue(newestCopy.waitForExistence(timeout: 5))
        XCTAssertTrue(onDevice.isSelected)
        let savedID = newestCopy.identifier
        XCTAssertTrue(savedID.hasPrefix("localLibrary.comic."))
        XCTAssertNotEqual(savedID, priorID)
        let saved = app.buttons[savedID]

        app.terminate()
        app.launch()
        XCTAssertTrue(onDevice.waitForExistence(timeout: 10))
        onDevice.tap()
        XCTAssertTrue(saved.waitForExistence(timeout: 5))
        saved.tap()
        XCTAssertTrue(app.navigationBars[name].waitForExistence(timeout: 5))
        let visibleLine = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", line)).firstMatch
        XCTAssertTrue(visibleLine.waitForExistence(timeout: 5))
        attachDesignScreenshot(app, named: "local-reader")

        app.buttons["localReader.edit"].tap()
        XCTAssertTrue(title.waitForExistence(timeout: 5))
        XCTAssertEqual(title.value as? String, name)
        attachDesignScreenshot(app, named: "local-editor")
        revealCaption(caption, in: app)
        XCTAssertEqual(caption.value as? String, line)
    }

    @MainActor
    private func revealCaption(_ field: XCUIElement, in app: XCUIApplication) {
        for _ in 0..<5 {
            if field.exists && field.isHittable { return }
            app.swipeUp()
        }
        XCTAssertTrue(field.isHittable, "The panel caption should be reachable in the editor form.")
    }
}
