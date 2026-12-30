import XCTest

/// Dictation in the Studio (docs/ios/README.md § 3, `dictate`): the page's mic brings up the app's panel, which shows the
/// words as they come; Done hands them to the page and Cancel adds nothing. The page is a test page, and the voice is
/// scripted, because a simulator recognises no speech on the device.
final class StudioDictationTests: XCTestCase {
    private static let pageWait: TimeInterval = 90

    @MainActor
    func testCancelAddsNothingAndDoneHandsTheWordsToThePage() {
        let app = launchDictationPage()
        let done = app.buttons["dictation.done"]
        let cancel = app.buttons["dictation.cancel"]

        app.webViews.buttons["Dictate"].tap()
        XCTAssertTrue(cancel.waitToExist(timeout: Self.pageWait), "The mic brings up the panel.\n" + app.debugDescription)
        XCTAssertTrue(waitUntil(cancel, isHittable: true))
        cancel.tap()
        XCTAssertTrue(app.webViews.staticTexts["Answer: cancelled"].waitToExist(timeout: Self.pageWait),
                      "Cancel leaves the page as it was.")
        waitForDismissal(of: done)

        app.webViews.buttons["Dictate"].tap()
        let words = app.staticTexts["dictation.words"]
        XCTAssertTrue(words.waitToExist(timeout: Self.pageWait), "The mic can be tapped again.")
        XCTAssertTrue(comesTrue(within: Self.pageWait) { words.label == "A fox paints the moon" },
                      "The panel shows the words as they come.")
        attachDesignScreenshot(app, named: "studio-dictation")
        XCTAssertTrue(waitUntil(done, isHittable: true))
        done.tap()
        XCTAssertTrue(app.webViews.staticTexts["Answer: success A fox paints the moon"].waitToExist(timeout: Self.pageWait),
                      "Done hands the words to the page.")
        waitForDismissal(of: done)
    }

    @MainActor
    func testTheButtonsStayInReachAtTheLargestTextSize() {
        let app = launchDictationPage(arguments: UITestLaunch.largestTextArguments)
        app.webViews.buttons["Dictate"].tap()
        let done = app.buttons["dictation.done"]
        XCTAssertTrue(done.waitToExist(timeout: Self.pageWait), "The mic brings up the panel.\n" + app.debugDescription)
        XCTAssertTrue(waitUntil(done, isHittable: true))
        XCTAssertTrue(waitUntil(app.buttons["dictation.cancel"], isHittable: true))
        attachDesignScreenshot(app, named: "studio-dictation-largest-text")
    }

    @MainActor
    private func launchDictationPage(arguments: [String] = []) -> XCUIApplication {
        continueAfterFailure = false
        let app = launchApp(environment: [
            "COMIC_UI_TEST_STUDIO_PAGE": Self.page,
            "COMIC_UI_TEST_DICTATION": "A fox|A fox paints|A fox paints the moon",
            AccountScenario.accountKey: "signedIn"
        ], arguments: arguments)
        app.openStudioWorkspace()
        XCTAssertTrue(app.webViews.staticTexts["Dictation: offered"].waitToExist(timeout: Self.pageWait),
                      "The app offers the page dictation.\n" + app.debugDescription)
        return app
    }

    private static let page = """
    <!doctype html>
    <html lang="en">
    <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Studio dictation test page</title>
    <style>
      body { font: 17px -apple-system, system-ui, sans-serif; margin: 24px; padding-top: 72px; }
      button { display: block; box-sizing: border-box; width: 100%; min-height: 44px; font: inherit; }
    </style>
    </head>
    <body>
    <p id="offer">Loading</p>
    <button id="mic" type="button">Dictate</button>
    <p id="answer"></p>
    <script>
      const say = (id, text) => { document.getElementById(id).textContent = text; };
      let next = 0;
      const ask = (type, fields = {}) =>
        window.webkit.messageHandlers.dsBridge.postMessage({ ...fields, v: 1, id: 'd' + (next += 1), type });
      document.getElementById('mic').addEventListener('click', async () => {
        const answer = await ask('dictate');
        say('answer', ['Answer:', answer.status, answer.text].filter(Boolean).join(' '));
      });
      ask('bridge.hello', { version: 2, actions: ['bridge.hello', 'dictate'] }).then((hello) => {
        say('offer', 'Dictation: ' + (hello.actions.includes('dictate') ? 'offered' : 'missing'));
      });
    </script>
    </body>
    </html>
    """
}
