import XCTest

/// The narrator's voice in Reader settings, at the largest text size: the voices this device has for the person's
/// language, Automatic first, and the choice is still there when the page opens again.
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
