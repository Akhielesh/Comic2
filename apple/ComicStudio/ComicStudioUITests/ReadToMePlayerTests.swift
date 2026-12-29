import XCTest

/// Read to me's bar: it shows the line being read, moves by line, and turns the page when the next line is on another.
/// A tap on the page brings the reader's row back, with the bar as one panel.
final class ReadToMePlayerTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testTheBarMovesByLineAndTurnsThePage() throws {
        continueAfterFailure = false
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=0&lang=hi",
                               publication: try fullyRecordedFixture(), audio: try silentRecording())
        let readToMe = app.buttons["reader.readToMe"]
        XCTAssertTrue(readToMe.waitToExist(timeout: 30))
        XCTAssertTrue(app.buttons["Cover"].exists)
        readToMe.tap()
        pauseReading(in: app, timeout: Self.wait)

        let line = app.staticTexts["readToMe.line"]
        XCTAssertTrue(line.waitToExist(timeout: Self.wait))
        // From the cover's title: its tagline, then page 2, since page 1 is withheld from the narrator.
        for _ in 1...2 {
            let before = line.label
            app.buttons["readToMe.nextLine"].tap()
            let moved = app.staticTexts.matching(identifier: "readToMe.line")
                .matching(NSPredicate(format: "label != %@", before)).first
            XCTAssertTrue(moved.waitToExist(timeout: Self.wait))
        }
        let art = app.descendants(matching: .any).matching(identifier: "Page 2 artwork").first
        XCTAssertTrue(art.waitToExist(timeout: Self.wait))
        showReaderBars(on: "Page 2", in: app)
        attachDesignScreenshot(app, named: "read-to-me-bar")
    }
}
