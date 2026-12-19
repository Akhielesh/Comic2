import UIKit
import XCTest

/// The published reader on every iPhone lane (iOS 17, the iOS 18.5 SDK and iOS 26), where the full reader suite does
/// not run. The comic is the bilingual fixture through COMIC_UI_TEST_PUBLICATION and its artwork comes through
/// COMIC_UI_TEST_ARTWORK (Debug simulator builds only). A shared link opens page 2 of the Hindi edition, and the
/// page's Transcript button shows its words: the explicit button that replaced a DisclosureGroup, whose button iOS 17
/// did not expose.
final class ReaderSmokeTests: XCTestCase {
    @MainActor
    func testTranscriptButtonShowsThePageWords() throws {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .portrait
        let app = XCUIApplication()
        app.launchEnvironment["COMIC_UI_TEST_PUBLICATION"] = try bilingualStory()
        let artwork = UIGraphicsImageRenderer(size: CGSize(width: 96, height: 32)).pngData { draw in
            UIColor.systemBlue.setFill()
            draw.fill(CGRect(x: 0, y: 0, width: 96, height: 32))
        }
        app.launchEnvironment["COMIC_UI_TEST_ARTWORK"] = artwork.base64EncodedString()
        app.launch()

        let library = app.tabBars.buttons["Library"]
        XCTAssertTrue(library.waitForExistence(timeout: 15))
        library.tap()
        let openShared = app.buttons["library.toolbar.openShared"]
        XCTAssertTrue(openShared.waitForExistence(timeout: 5))
        openShared.tap()
        let input = app.textFields["sharedLink.input"]
        XCTAssertTrue(input.waitForExistence(timeout: 5))
        input.tap()
        input.typeText("https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=2&lang=hi")
        app.buttons["sharedLink.preview"].tap()

        XCTAssertTrue(app.buttons["Page 2"].waitForExistence(timeout: 10), "The shared link must open page 2.")
        let transcript = app.buttons["Transcript"]
        XCTAssertTrue(transcript.waitForExistence(timeout: 5),
                      "The Transcript button is missing. Accessibility tree:\n" + app.debugDescription)
        let words = app.descendants(matching: .any).matching(identifier: "reader.transcriptText").firstMatch
        XCTAssertFalse(words.exists, "The transcript starts hidden.")
        transcript.tap()
        XCTAssertTrue(words.waitForExistence(timeout: 5), "Tapping Transcript must show the page's words.")
        let passage = words.label + " " + (words.value as? String ?? "")
        XCTAssertTrue(passage.contains("कहानी पूरी हुई।"), "The transcript must hold page 2's Hindi caption.")
    }

    /// The fixture the package tests read, with the story-under page design PublishedReaderTests gives it.
    private func bilingualStory() throws -> String {
        let bundle = Bundle(for: ReaderSmokeTests.self)
        let url = try XCTUnwrap(bundle.url(forResource: "bilingual-book", withExtension: "json"))
        let data = try Data(contentsOf: url)
        var fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        var document = try XCTUnwrap(fixture["doc"] as? [String: Any])
        document["pageDesign"] = ["id": "story_under", "paper": "kraft", "frames": "rough"]
        fixture["doc"] = document
        return String(decoding: try JSONSerialization.data(withJSONObject: fixture), as: UTF8.self)
    }
}
