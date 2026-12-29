import XCTest

/// Read to me's bar: it shows the line being read, moves by line, and turns the page when the next line is on another.
/// A tap on the page brings the reader's row back, with the bar as one panel. A line longer than its place moves along
/// with the voice, until a finger moves it.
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
    /// At the largest text size, where most lines are longer than their place. The page is full of such lines, so one of
    /// them is being read however long the simulator takes to look.
    @MainActor
    func testALongLineMovesAlongUntilAFingerMovesIt() throws {
        continueAfterFailure = false
        let app = launchApp(environment: [
            UITestLaunch.openURLKey: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=2&lang=hi",
            "COMIC_UI_TEST_PUBLICATION": try longLinesFixture(),
            "COMIC_UI_TEST_ARTWORK": twoPanelArtwork().base64EncodedString(),
            "COMIC_UI_TEST_AUDIO": try silentRecording().base64EncodedString()
        ], arguments: UITestLaunch.largestTextArguments)
        let readToMe = app.buttons["reader.readToMe"]
        XCTAssertTrue(readToMe.waitToExist(timeout: 30))
        readToMe.tap()

        // Play stands under the line's place, so a line that reaches past Play's top has words that do not show yet.
        let line = app.staticTexts["readToMe.line"]
        let play = app.buttons["readToMe.playPause"]
        XCTAssertTrue(play.waitToExist(timeout: Self.wait))
        XCTAssertTrue(line.waitToExist(timeout: Self.wait))
        let showsItsEnd = { line.frame.maxY <= play.frame.minY }
        XCTAssertGreaterThan(line.frame.height, play.frame.height * 3, "The line should be longer than its place.")
        XCTAssertTrue(comesTrue(within: 150, showsItsEnd), "The last words should show while they are read.")
        attachDesignScreenshot(app, named: "read-to-me-long-line")

        let words = line.label
        let lastRow = line.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.95))
        lastRow.press(forDuration: 0.05, thenDragTo: lastRow.withOffset(CGVector(dx: 0, dy: 120)),
                      withVelocity: .slow, thenHoldForDuration: 0.2)
        XCTAssertTrue(comesTrue(within: Self.wait) { !showsItsEnd() }, "A finger can go back to the words before.")
        XCTAssertFalse(comesTrue(within: 3) { showsItsEnd() && line.label == words },
                       "The words stay where the finger left them until the next line.")
    }

    /// Page 2 with twelve lines, each with thirty seconds of a recording. No two next to each other are the same.
    private func longLinesFixture() throws -> String {
        var fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(try fullyRecordedFixture().utf8)) as? [String: Any])
        var document = try XCTUnwrap(fixture["doc"] as? [String: Any])
        var pages = try XCTUnwrap(document["pages"] as? [[String: Any]])
        var panels = try XCTUnwrap(pages[1]["panels"] as? [[String: Any]])
        var cast = try XCTUnwrap(document["castAudio"] as? [String: Any])
        var editions = try XCTUnwrap(cast["editions"] as? [String: [String: Any]])
        let recording = try XCTUnwrap(editions["hi"]?["ln_end"])
        let texts = ["The lanterns went out, and the long street was quiet.",
                     "Nobody saw the small boat leave before it was light."]
        panels[0]["lines"] = (0..<12).map { ["id": "ln_long_\($0)", "kind": "caption", "text": texts[$0 % 2]] }
        for number in 0..<12 { editions["hi"]?["ln_long_\(number)"] = recording }
        pages[1]["panels"] = panels
        document["pages"] = pages
        cast["editions"] = editions
        document["castAudio"] = cast
        fixture["doc"] = document
        return String(decoding: try JSONSerialization.data(withJSONObject: fixture), as: UTF8.self)
    }
}
