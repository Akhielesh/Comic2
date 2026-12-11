import UIKit
import XCTest

final class PublishedReaderTests: XCTestCase {
    @MainActor
    func testHindiDeepLinkPageNavigationAndEditionSwitch() throws {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .portrait
        let app = XCUIApplication()
        app.launchEnvironment["COMIC_UI_TEST_PUBLICATION"] = try bilingualStoryFixture()
        let image = UIGraphicsImageRenderer(size: CGSize(width: 96, height: 32)).pngData { draw in
            UIColor.systemBlue.setFill()
            draw.fill(CGRect(x: 0, y: 0, width: 96, height: 32))
        }
        app.launchEnvironment["COMIC_UI_TEST_ARTWORK"] = image.base64EncodedString()
        app.launch()

        let library = app.tabBars.buttons["Library"]
        XCTAssertTrue(library.waitForExistence(timeout: 15))
        library.tap()
        app.buttons["library.toolbar.openShared"].tap()
        let input = app.textFields["sharedLink.input"]
        XCTAssertTrue(input.waitForExistence(timeout: 5))
        input.tap()
        input.typeText("https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=2&lang=hi")
        app.buttons["sharedLink.preview"].tap()

        XCTAssertTrue(app.navigationBars["मसाले की दौड़"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["Page 2"].exists)
        XCTAssertTrue(app.images["Page 2 artwork"].waitForExistence(timeout: 5))
        let previous = app.buttons["Previous page"]
        let next = app.buttons["Next page"]
        XCTAssertTrue(previous.isEnabled)
        XCTAssertTrue(next.exists)
        XCTAssertFalse(next.isEnabled)
        assertStoryTranscript(in: app, contains: "कहानी पूरी हुई।")

        previous.tap()
        XCTAssertTrue(app.buttons["Page 1"].waitForExistence(timeout: 5))
        XCTAssertTrue(next.isEnabled)
        next.tap()
        XCTAssertTrue(app.buttons["Page 2"].waitForExistence(timeout: 5))

        app.buttons["reader.editions"].tap()
        let english = app.buttons["English"]
        if !english.exists { app.buttons["Edition"].tap() }
        XCTAssertTrue(english.waitForExistence(timeout: 5))
        english.tap()
        XCTAssertTrue(app.navigationBars["Spice Run"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Page 2"].exists)
        assertStoryTranscript(in: app, contains: "The end.")
    }

    @MainActor
    private func assertStoryTranscript(in app: XCUIApplication, contains caption: String) {
        let disclosure = app.buttons["Transcript"]
        XCTAssertTrue(disclosure.waitForExistence(timeout: 5))
        let text = app.descendants(matching: .any).matching(identifier: "reader.transcriptText").firstMatch
        if !text.exists { disclosure.tap() }
        XCTAssertTrue(text.waitForExistence(timeout: 5))
        let passage = text.label + " " + (text.value as? String ?? "")
        XCTAssertTrue(passage.contains(caption), "Missing published caption: " + caption)
    }

    private func bilingualStoryFixture() throws -> String {
        let bundle = Bundle(for: PublishedReaderTests.self)
        let url = try XCTUnwrap(bundle.url(forResource: "bilingual-book", withExtension: "json"))
        let data = try Data(contentsOf: url)
        var fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        var document = try XCTUnwrap(fixture["doc"] as? [String: Any])
        document["pageDesign"] = ["id": "story_under", "paper": "kraft", "frames": "rough"]
        fixture["doc"] = document
        return String(decoding: try JSONSerialization.data(withJSONObject: fixture), as: UTF8.self)
    }
}
