import XCTest

/// Reporting a member's comic from the reader, with the report route and the person check scripted: offline the first
/// time, which keeps what was typed, then sent.
final class ReportComicTests: XCTestCase {
    @MainActor
    func testAReportThatCouldNotBeSentKeepsItsWordsAndThenGoes() throws {
        continueAfterFailure = false
        let route: [String: Any] = [
            "method": "POST", "host": "dreamstreamstudio.ai", "path": "/api/comic/public/s/Ab3dEf6hIj9kLm2nP/report",
            "steps": [["fail": "notConnectedToInternet"], ["status": 202, "body": ["ok": true]]] as [[String: Any]]
        ]
        let image = try XCTUnwrap(Bundle(for: ReportComicTests.self).url(forResource: "OriginalParrotPage",
                                                                         withExtension: "webp"))
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try AccountScenario.json([route]),
            AccountScenario.personCheckKey: "passes",
            UITestLaunch.openURLKey: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=2&lang=en",
            "COMIC_UI_TEST_PUBLICATION": try bilingualStoryFixture(),
            "COMIC_UI_TEST_ARTWORK": try Data(contentsOf: image).base64EncodedString()
        ])
        let more = app.buttons["reader.more"]
        XCTAssertTrue(more.waitToExist(timeout: 30))
        more.tap()
        let report = app.comicMenuItem("comic.report", named: "Report this comic")
        XCTAssertTrue(report.waitToExist(timeout: 15))
        for name in ["Block this creator", "Sign in to block a creator"] {
            XCTAssertFalse(app.buttons[name].exists, "A server that cannot block offers nothing: \(name)")
        }
        report.tap()

        let send = app.buttons["report.send"]
        XCTAssertTrue(send.waitToExist(timeout: 15))
        XCTAssertFalse(send.isEnabled, "A report needs a reason.")
        XCTAssertTrue(app.switches["report.page"].exists, "Opened from a page, it can be about that page.")
        app.buttons["report.reason.hateful"].tap()
        // A field of several lines is a text view on some systems and a text field on others.
        let note = app.descendants(matching: .any).matching(identifier: "report.note").first
        XCTAssertTrue(note.exists)
        note.tapToType()
        note.typeText("The second panel")
        XCTAssertTrue(send.isEnabled)
        XCTAssertTrue(comesTrue(within: 15) { note.frame.maxY <= send.frame.minY }, "The note stays in sight.")
        attachDesignScreenshot(app, named: "report-comic")
        send.tap()

        let problem = app.descendants(matching: .any).matching(identifier: "report.problem").first
        XCTAssertTrue(problem.waitToExist(timeout: 30), "A report that was not sent says so.")
        XCTAssertTrue(problem.label.hasPrefix("You’re offline"))
        XCTAssertEqual(note.value as? String, "The second panel", "What was typed stays.")

        XCTAssertTrue(waitUntil(send, isHittable: true))
        send.tap()
        let thanks = app.staticTexts["report.thanks"]
        XCTAssertTrue(thanks.waitToExist(timeout: 30))
        app.buttons["report.done"].tap()
        waitForDismissal(of: thanks)
        XCTAssertTrue(waitUntil(more, isHittable: true), "The reader is still there.")
    }
}
