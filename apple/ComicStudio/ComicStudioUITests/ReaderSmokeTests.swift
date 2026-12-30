import UIKit
import XCTest

/// The published reader on every iPhone lane (iOS 17, the iOS 18.5 SDK and iOS 26), where the full reader suite does
/// not run. The comic is the bilingual fixture through COMIC_UI_TEST_PUBLICATION and its artwork comes through
/// COMIC_UI_TEST_ARTWORK (Debug simulator builds only). A shared link opens page 2 of the Hindi edition, and the
/// page's Transcript button shows its words: the explicit button that replaced a DisclosureGroup, whose button iOS 17
/// did not expose. The book has a page design, so the app draws the page whole on each of these systems. The page before
/// it has a picture that does not come, and offers its words beside Try again.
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
        app.launchEnvironment["COMIC_UI_TEST_ARTWORK_FAILS"] = "page-0123456789ab:99"
        startApp(app)

        let library = app.tabBars.buttons["Library"]
        XCTAssertTrue(library.waitToExist(timeout: 15))
        library.tap()
        let openShared = app.buttons["library.toolbar.openShared"]
        XCTAssertTrue(openShared.waitToExist(timeout: 15))
        openShared.tap()
        let input = app.textFields["sharedLink.input"]
        XCTAssertTrue(input.waitToExist(timeout: 15))
        input.tapToType()
        input.typeText("https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=2&lang=hi")
        app.buttons["sharedLink.preview"].tap()

        XCTAssertTrue(app.buttons["Page 2"].waitToExist(timeout: 15), "The shared link must open page 2.")
        let page = app.descendants(matching: .any).matching(identifier: "Page 2 artwork").first
        XCTAssertTrue(page.waitToExist(timeout: 30))
        XCTAssertFalse(app.buttons["Read original layout"].exists, "The app draws the page itself.")
        let transcript = app.buttons["Transcript"]
        XCTAssertTrue(transcript.waitToExist(timeout: 15),
                      "The Transcript button is missing. Accessibility tree:\n" + app.debugDescription)
        let words = app.descendants(matching: .any).matching(identifier: "reader.transcriptText").first
        XCTAssertFalse(words.exists, "The transcript starts hidden.")
        transcript.tap()
        XCTAssertTrue(words.waitToExist(timeout: 15), "Tapping Transcript must show the page's words.")
        XCTAssertTrue(transcriptLine("कहानी पूरी हुई।", in: app).waitToExist(timeout: 15),
                      "The transcript must hold page 2's Hindi caption.")

        let done = app.buttons["reader.transcript.done"]
        done.tap()
        waitForDismissal(of: done)
        let previous = app.buttons["reader.previousPage"]
        XCTAssertTrue(waitUntil(previous, isHittable: true))
        previous.tap()
        XCTAssertTrue(app.buttons["reader.page.retry"].waitToExist(timeout: 30), "Page 1 could not load.")
        let show = app.buttons["Show transcript"]
        XCTAssertTrue(waitUntil(show, isHittable: true), "Its words came with the comic.")
        show.tap()
        XCTAssertTrue(transcriptLine("चलो!", in: app).waitToExist(timeout: 15))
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
