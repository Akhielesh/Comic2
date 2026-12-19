import XCTest

/// An on-device draft from My comics' "On this iPhone" (Debug builds only: New draft is the prototype, R1): make one,
/// save it, relaunch, and it reopens with its words, keeping its local id. The network is scripted away.
final class LocalStudioTests: XCTestCase {
    @MainActor
    func testSaveAndReopenComicAfterRelaunch() throws {
        continueAfterFailure = false
        let app = launchApp()
        let myComics = app.tab("My comics")
        XCTAssertTrue(myComics.waitForExistence(timeout: 15))
        myComics.tap()

        let newDraft = app.buttons["myComics.newDraft"]
        XCTAssertTrue(newDraft.waitForExistence(timeout: 5))
        let name = "Paper Harbor"
        let newestCopy = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name + ",")).firstMatch
        let priorID = newestCopy.exists ? newestCopy.identifier : nil
        newDraft.tap()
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
        XCTAssertTrue(myComics.isSelected)
        let savedID = newestCopy.identifier
        XCTAssertTrue(savedID.hasPrefix("localLibrary.comic."))
        XCTAssertNotEqual(savedID, priorID)
        let saved = app.buttons[savedID]

        app.terminate()
        app.launch()
        XCTAssertTrue(myComics.waitForExistence(timeout: 15))
        myComics.tap()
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
