import XCTest

/// The narrator's voice in Reader settings, at the largest text size: the voices this device has for the person's
/// language, Automatic first, and the choice is still there when the page opens again. And what VoiceOver has to read on
/// a page without its picture.
final class ReaderVoiceTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testTheNarratorsVoiceIsChosenAndKept() throws {
        continueAfterFailure = false
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try libraryScenario(),
            "COMIC_UI_TEST_VOICES": "Juniper|en-US|standard,Rowan|en-GB|standard,Meera|hi-IN|enhanced"
        ], arguments: UITestLaunch.largestTextArguments)
        let avatar = app.buttons.matching(identifier: "shell.account").first
        XCTAssertTrue(waitUntil(avatar, isHittable: true, timeout: 30))
        avatar.tap()
        XCTAssertTrue(app.buttons["account.done"].waitToExist(timeout: Self.wait))
        open(app.buttons["account.reading"], in: app)
        open(app.buttons["account.reading.settings"], in: app)

        choose("Rowan", in: app)
        attachDesignScreenshot(app, named: "reader-settings-voice")
        app.navigationBars["Reader settings"].buttons.first.tap()
        open(app.buttons["account.reading.settings"], in: app)
        bringUp(voiceRow(in: app), in: app)
        XCTAssertTrue(voiceRow(saying: "Rowan", in: app).exists, "The choice should be kept.")
        choose("Automatic", in: app)
    }

    /// At the largest text size and in the dark. Page 2's picture is kept on its way, and page 1's does not come at all.
    @MainActor
    func testAPageHasItsWordsWithoutItsPicture() throws {
        continueAfterFailure = false
        let app = launchApp(environment: [
            UITestLaunch.openURLKey: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=2&lang=hi",
            "COMIC_UI_TEST_PUBLICATION": try bilingualStoryFixture(),
            "COMIC_UI_TEST_ARTWORK": magentaPicture().base64EncodedString(),
            "COMIC_UI_TEST_ARTWORK_LATE": "p2-0123456789ab",
            "COMIC_UI_TEST_ARTWORK_FAILS": "page-0123456789ab:99"
        ].inTheDark, arguments: UITestLaunch.largestTextArguments)
        closeOpenTranscript(in: app)
        let waiting = app.descendants(matching: .any).matching(identifier: "Page 2 waiting").first
        let page = app.descendants(matching: .any).matching(identifier: "Page 2 artwork").first
        XCTAssertTrue(waiting.waitToExist(timeout: Self.wait))
        XCTAssertFalse(page.exists, "Nothing of the picture is there yet.")
        XCTAssertEqual(waiting.label, "Page 2 of 2")
        let says = waiting.value as? String ?? ""
        XCTAssertTrue(says.hasPrefix("The picture is still loading. "), says)
        XCTAssertTrue(says.contains("कहानी पूरी हुई।"), says)
        attachDesignScreenshot(app, named: "reader-page-waiting-largest-dark")
        try auditPageAtLargestText(of: app)

        let place = CGPoint(x: waiting.frame.midX, y: waiting.frame.midY)
        letPicturesCome()
        XCTAssertTrue(page.waitToExist(timeout: 30), "The page has its picture.")
        waitForDismissal(of: waiting)
        XCTAssertEqual(page.label, "Page 2 of 2")
        XCTAssertEqual(page.value as? String, String(says.dropFirst("The picture is still loading. ".count)))
        XCTAssertTrue(page.frame.contains(place), "It is where the page waited.")
        XCTAssertTrue(app.buttons["Page 2"].exists, "The reader is still on it.")

        app.buttons["reader.previousPage"].tap()
        let retry = app.buttons["reader.page.retry"], transcript = app.buttons["Show transcript"]
        XCTAssertTrue(retry.waitToExist(timeout: 30))
        bringUp(retry, in: app)
        attachDesignScreenshot(app, named: "reader-page-failed-largest-dark")
        try auditPageAtLargestText(of: app)
        XCTAssertLessThan(retry.frame.maxY, transcript.frame.minY + 1, "The buttons stand under one another.")
        bringUp(app.buttons["Open in browser"], in: app)
        XCTAssertTrue(app.frame.contains(app.buttons["Open in browser"].frame), "The words of a button wrap.")
        bringUp(transcript, in: app)
        transcript.tap()
        XCTAssertTrue(transcriptLine("चलो!", in: app).waitToExist(timeout: Self.wait))
    }

    @MainActor
    private func open(_ row: XCUIElement, in app: XCUIApplication) {
        // The page it is on comes first; the row may still be further down.
        _ = row.waitToExist(timeout: 5)
        bringUp(row, in: app)
        row.tap()
    }

    @MainActor
    private func choose(_ voice: String, in app: XCUIApplication) {
        let row = voiceRow(in: app)
        bringUp(row, in: app)
        row.tap()
        let choice = app.buttons.matching(NSPredicate(
            format: "label == %@ AND identifier != %@", voice, "reader.settings.voice"
        )).first
        XCTAssertTrue(choice.waitToExist(timeout: Self.wait))
        choice.tap()
        XCTAssertTrue(voiceRow(saying: voice, in: app).waitToExist(timeout: Self.wait))
    }

    /// At this text size a row can be under the edge of the screen, where a list may not have made it yet.
    @MainActor
    private func bringUp(_ row: XCUIElement, in app: XCUIApplication) {
        for _ in 0..<8 {
            if waitUntil(row, isHittable: true, timeout: 2) { break }
            app.swipeUp(velocity: .slow)
        }
        XCTAssertTrue(waitUntil(row, isHittable: true))
    }

    @MainActor
    private func voiceRow(in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: "reader.settings.voice").first
    }

    /// The row with its choice, which iOS gives as the row's value or as a part of its name.
    @MainActor
    private func voiceRow(saying voice: String, in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: "reader.settings.voice")
            .matching(NSPredicate(format: "label CONTAINS %@ OR value CONTAINS %@", voice, voice)).first
    }
}
