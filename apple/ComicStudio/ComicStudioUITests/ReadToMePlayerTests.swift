import XCTest

/// Read to me's bar: it shows the line being read, moves by line, and turns the page when the next line is on another.
final class ReadToMePlayerTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testTheBarMovesByLineAndTurnsThePage() throws {
        continueAfterFailure = false
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=0&lang=hi",
                               publication: try fullyRecordedFixture(), audio: try silentRecording())
        let readToMe = app.buttons["reader.readToMe"]
        XCTAssertTrue(readToMe.waitForExistence(timeout: 30))
        XCTAssertTrue(app.buttons["Cover"].exists)
        readToMe.tap()
        pauseReading(in: app, timeout: Self.wait)

        let line = app.staticTexts["readToMe.line"]
        XCTAssertTrue(line.waitForExistence(timeout: Self.wait))
        attachDesignScreenshot(app, named: "read-to-me-bar")
        // From the cover's title: its tagline, then page 2, since page 1 is withheld from the narrator.
        for _ in 1...2 {
            let before = line.label
            app.buttons["readToMe.nextLine"].tap()
            let moved = app.staticTexts.matching(identifier: "readToMe.line")
                .matching(NSPredicate(format: "label != %@", before)).firstMatch
            XCTAssertTrue(moved.waitForExistence(timeout: Self.wait))
        }
        XCTAssertTrue(app.buttons["Page 2"].waitForExistence(timeout: Self.wait))
    }
}
