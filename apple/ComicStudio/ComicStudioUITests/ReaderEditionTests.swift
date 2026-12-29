import XCTest

/// The published reader opened from a link (Hindi edition, page 2): page buttons, Previous and Next, the transcript's
/// sheet, and switching to English on the same page. The link opens through the Debug launch route, so the test does
/// not depend on the Library; the title is checked through `assertReaderTitle`, so it holds when the reader draws its
/// own chrome. And the one question for a link that names no language.
final class ReaderEditionTests: XCTestCase {
    @MainActor
    func testHindiDeepLinkPageNavigationAndEditionSwitch() throws {
        continueAfterFailure = false
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=2&lang=hi",
                               publication: try bilingualStoryFixture())
        assertReaderTitle("मसाले की दौड़", in: app)
        XCTAssertTrue(app.buttons["Page 2"].exists)
        let artwork = app.descendants(matching: .any).matching(identifier: "Page 2 artwork").first
        XCTAssertTrue(artwork.waitToExist(timeout: 15))
        let previous = app.buttons["reader.previousPage"]
        let next = app.buttons["reader.nextPage"]
        XCTAssertTrue(previous.isEnabled)
        XCTAssertTrue(next.isEnabled, "After the last page comes the End card.")
        assertStoryTranscript(in: app, contains: "कहानी पूरी हुई।")

        previous.tap()
        XCTAssertTrue(app.buttons["Page 1"].waitToExist(timeout: 15))
        XCTAssertTrue(next.isEnabled)
        next.tap()
        XCTAssertTrue(app.buttons["Page 2"].waitToExist(timeout: 15))

        app.buttons["reader.editions"].tap()
        let english = app.buttons["English"]
        if !english.exists { app.buttons["Edition"].tap() }
        XCTAssertTrue(english.waitToExist(timeout: 15))
        english.tap()
        assertReaderTitle("Spice Run", in: app, timeout: 15)
        XCTAssertTrue(app.buttons["Page 2"].waitToExist(timeout: 15), "A new edition keeps the page.")
        assertStoryTranscript(in: app, contains: "The end.")
    }

    /// The device is set to Hindi, the link names no language, and the comic was made in English.
    @MainActor
    func testALinkWithoutALanguageAsksWhichEditionToRead() throws {
        continueAfterFailure = false
        // It is an unlisted comic, of which the app keeps no place: an earlier run does not take the question away.
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=2",
                               publication: try bilingualStoryFixture(), languages: "hi,en")
        let question = app.alerts.first
        XCTAssertTrue(question.waitToExist(timeout: 30), "The reader asks before anything is read.")
        XCTAssertTrue(question.buttons["Read in English"].exists)
        attachDesignScreenshot(app, named: "edition-question")
        question.buttons["Read in Hindi"].tap()
        waitForDismissal(of: question)
        assertReaderTitle("मसाले की दौड़", in: app, timeout: 15)
        XCTAssertTrue(app.buttons["Page 2"].waitToExist(timeout: 15), "The page stays.")
    }

    /// Opens the transcript, checks its words and closes it again.
    @MainActor
    private func assertStoryTranscript(in app: XCUIApplication, contains caption: String) {
        let transcript = app.buttons["Transcript"]
        guard transcript.waitToExist(timeout: 15) else {
            XCTFail("The Transcript control is missing. Accessibility tree:\n" + app.debugDescription)
            return
        }
        let text = app.descendants(matching: .any).matching(identifier: "reader.transcriptText").first
        transcript.tap()
        XCTAssertTrue(text.waitToExist(timeout: 15))
        let passage = text.label + " " + (text.value as? String ?? "")
        XCTAssertTrue(passage.contains(caption), "Missing published caption: " + caption)
        app.buttons["reader.transcript.done"].tap()
        waitForDismissal(of: text)
        XCTAssertTrue(waitUntil(transcript, isHittable: true))
    }
}
