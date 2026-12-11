import CoreGraphics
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

        let create = app.buttons["localLibrary.create"]
        XCTAssertTrue(create.waitForExistence(timeout: 5))
        create.tap()
        let title = app.textFields["localEditor.title"]
        XCTAssertTrue(title.waitForExistence(timeout: 5))
        let originalTitle = try XCTUnwrap(title.value as? String)
        let name = "Paper Harbor " + UUID().uuidString.prefix(6)
        title.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
        title.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: originalTitle.count) + name + "\n")
        XCTAssertEqual(title.value as? String, name)

        let caption = app.descendants(matching: .any).matching(identifier: "localEditor.caption").firstMatch
        revealCaption(caption, in: app)
        caption.tap()
        let line = "The harbor lights blinked twice."
        caption.typeText(line)
        app.buttons["localEditor.save"].tap()
        let saved = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
        XCTAssertTrue(saved.waitForExistence(timeout: 5))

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
        revealCaption(caption, in: app)
        XCTAssertEqual(caption.value as? String, line)
        attachDesignScreenshot(app, named: "local-editor")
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
