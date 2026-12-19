import UIKit
import XCTest

final class PublishedReaderTests: XCTestCase {
    @MainActor
    func testPublicLibraryFeaturedCover() throws {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .portrait
        let app = XCUIApplication()
        app.launch()
        let library = app.tabBars.buttons["Library"]
        XCTAssertTrue(library.waitForExistence(timeout: 10))
        library.tap()
        let feature = app.buttons["library.featured"]
        XCTAssertTrue(feature.waitForExistence(timeout: 30), "The public catalog must load a featured Studio Original.")
        XCTAssertTrue(feature.isHittable)
        attachDesignScreenshot(app, named: "public-library")
    }

    @MainActor
    func testHindiDeepLinkPageNavigationAndEditionSwitch() throws {
        continueAfterFailure = false
        let app = openReader(publication: try bilingualStoryFixture())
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
    func testReadToMeFollowsTheCurrentPage() throws {
        continueAfterFailure = false
        let bundle = Bundle(for: PublishedReaderTests.self)
        let wav = try XCTUnwrap(bundle.url(forResource: "silent-cast-line", withExtension: "wav"))
        let app = openReader(publication: try bilingualStoryFixture(withCastRecording: true),
                                  audio: try Data(contentsOf: wav))
        let readToMe = app.buttons["reader.readToMe"]
        XCTAssertTrue(readToMe.waitForExistence(timeout: 10))
        XCTAssertEqual(readToMe.label, "Read to Me")
        XCTAssertTrue(readToMe.isHittable)
        readToMe.tap()
        let playing = app.buttons.matching(identifier: "reader.readToMe")
            .matching(NSPredicate(format: "label == %@", "Stop reading")).firstMatch
        XCTAssertTrue(playing.waitForExistence(timeout: 5))

        app.buttons["Previous page"].tap()
        XCTAssertTrue(app.buttons["Page 1"].waitForExistence(timeout: 5))
        XCTAssertFalse(readToMe.exists)

        app.buttons["Next page"].tap()
        XCTAssertTrue(app.buttons["Page 2"].waitForExistence(timeout: 5))
        XCTAssertTrue(readToMe.waitForExistence(timeout: 5))
        XCTAssertEqual(readToMe.label, "Read to Me")
        XCTAssertTrue(readToMe.isEnabled)
    }

    @MainActor
    func testReadStudioOriginalPage() throws {
        continueAfterFailure = false
        // Offline projection of server/assets/originals/parrots/book.json and its second lettered page.
        let bundle = Bundle(for: PublishedReaderTests.self)
        let metadata = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "json"))
        let image = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "webp"))
        let app = openReader(publication: try String(contentsOf: metadata, encoding: .utf8),
                             link: "https://comics.dreamstreamstudio.ai/c/DSOriginalBird001?p=2&lang=en",
                             artwork: try Data(contentsOf: image))
        XCTAssertTrue(app.navigationBars["The Weaver and the Seventh Parrot"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.images["Page 2 artwork"].waitForExistence(timeout: 5))
        attachDesignScreenshot(app, named: "published-reader")
        let focus = app.buttons["reader.focus"]
        XCTAssertTrue(focus.waitForExistence(timeout: 5))
        focus.tap()
        let exitFocus = app.buttons.matching(identifier: "reader.focus")
            .matching(NSPredicate(format: "label == %@", "Exit reading focus")).firstMatch
        XCTAssertTrue(exitFocus.waitForExistence(timeout: 5))
        attachDesignScreenshot(app, named: "focused-page")
        exitFocus.tap()
        XCTAssertTrue(app.buttons["sharedLink.close"].waitForExistence(timeout: 5))
    }

    @MainActor
    private func openReader(publication: String, link: String = "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=2&lang=hi",
                            artwork: Data? = nil, audio: Data? = nil) -> XCUIApplication {
        XCUIDevice.shared.orientation = .portrait
        let app = XCUIApplication()
        app.launchEnvironment["COMIC_UI_TEST_PUBLICATION"] = publication
        if let audio {
            app.launchEnvironment["COMIC_UI_TEST_AUDIO"] = audio.base64EncodedString()
        }
        let image = artwork ?? UIGraphicsImageRenderer(size: CGSize(width: 96, height: 32)).pngData { draw in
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
        input.typeText(link)
        app.buttons["sharedLink.preview"].tap()
        return app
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

    private func bilingualStoryFixture(withCastRecording: Bool = false) throws -> String {
        let bundle = Bundle(for: PublishedReaderTests.self)
        let url = try XCTUnwrap(bundle.url(forResource: "bilingual-book", withExtension: "json"))
        let data = try Data(contentsOf: url)
        var fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        var document = try XCTUnwrap(fixture["doc"] as? [String: Any])
        document["pageDesign"] = ["id": "story_under", "paper": "kraft", "frames": "rough"]
        if withCastRecording {
            let path = "pub/K1234567890abcdefghijk/audio-0123456789ab.wav"
            document["castAudio"] = ["editions": ["hi": ["ln_end": ["path": path, "ms": 8000]]]]
            var urls = try XCTUnwrap(fixture["urls"] as? [String: String])
            urls[path] = "https://bdjfmxfmhqhzvgrhbbzm.supabase.co/storage/v1/object/public/comic-assets/" + path
            fixture["urls"] = urls

            var pages = try XCTUnwrap(document["pages"] as? [[String: Any]])
            let first = try XCTUnwrap(pages.firstIndex { $0["n"] as? Int == 1 })
            pages[first]["render"] = ["withheld": "safety"]
            document["pages"] = pages
        }
        fixture["doc"] = document
        return String(decoding: try JSONSerialization.data(withJSONObject: fixture), as: UTF8.self)
    }
}
