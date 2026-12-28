import XCTest

/// Read to me on a shared link: it starts on the page shown, pauses in its bar, goes along when the person turns the
/// page (even to one with nothing to read) and ends with Close. The link opens through the Debug launch route.
final class ReadToMeTests: XCTestCase {
    /// How long each step may take to show: while the line plays, a busy CI simulator has taken over 30 seconds over
    /// one look at the screen, although the recording shows the button change at once. A wait ends as soon as it shows.
    private static let wait: TimeInterval = 15

    @MainActor
    func testReadToMeFollowsTheCurrentPage() throws {
        continueAfterFailure = false
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=2&lang=hi",
                               publication: try fullyRecordedFixture(), audio: try silentRecording())
        let readToMe = app.buttons["reader.readToMe"]
        XCTAssertTrue(readToMe.waitForExistence(timeout: 30))
        XCTAssertEqual(readToMe.label, "Read to Me")
        XCTAssertTrue(readToMe.isHittable)
        readToMe.tap()
        // Paused first: this is the last page, and the reading ends by itself if the simulator is slow to look.
        pauseReading(in: app, timeout: Self.wait)
        let playing = app.buttons.matching(identifier: "reader.readToMe")
            .matching(NSPredicate(format: "label == %@", "Stop reading")).firstMatch

        // Page 1 is withheld from the narrator: the reading rests there rather than ending.
        app.buttons["reader.previousPage"].tap()
        XCTAssertTrue(app.buttons["Page 1"].waitForExistence(timeout: Self.wait))
        XCTAssertTrue(playing.waitForExistence(timeout: Self.wait))

        app.buttons["reader.nextPage"].tap()
        XCTAssertTrue(app.buttons["Page 2"].waitForExistence(timeout: Self.wait))
        app.buttons["readToMe.close"].tap()
        let offered = app.buttons.matching(identifier: "reader.readToMe")
            .matching(NSPredicate(format: "label == %@", "Read to Me")).firstMatch
        XCTAssertTrue(offered.waitForExistence(timeout: Self.wait))
        XCTAssertTrue(offered.isEnabled)
        waitForDismissal(of: app.buttons["readToMe.playPause"])
    }
}

extension XCTestCase {
    /// The bilingual fixture with a recording for every Hindi line, so a reading lasts and needs no voice from the
    /// simulator. Page 1 stays withheld from the narrator.
    func fullyRecordedFixture() throws -> String {
        let data = Data(try bilingualStoryFixture(withCastRecording: true).utf8)
        var fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        var document = try XCTUnwrap(fixture["doc"] as? [String: Any])
        var cast = try XCTUnwrap(document["castAudio"] as? [String: Any])
        var editions = try XCTUnwrap(cast["editions"] as? [String: [String: Any]])
        let recording = try XCTUnwrap(editions["hi"]?["ln_end"])
        for line in ["title", "tagline", "ln_missing"] { editions["hi"]?[line] = recording }
        cast["editions"] = editions
        document["castAudio"] = cast
        fixture["doc"] = document
        return String(decoding: try JSONSerialization.data(withJSONObject: fixture), as: UTF8.self)
    }

    /// Thirty seconds of silence: long enough for a slow simulator to reach Pause while the first line plays.
    func silentRecording() throws -> Data {
        let wav = try XCTUnwrap(Bundle(for: type(of: self)).url(forResource: "silent-cast-line", withExtension: "wav"))
        return try Data(contentsOf: wav)
    }

    /// Pauses the reading in its bar and waits until the bar offers Play.
    @MainActor
    func pauseReading(in app: XCUIApplication, timeout: TimeInterval) {
        let control = app.buttons["readToMe.playPause"]
        XCTAssertTrue(control.waitForExistence(timeout: timeout))
        control.tap()
        let paused = app.buttons.matching(identifier: "readToMe.playPause")
            .matching(NSPredicate(format: "label == %@", "Play")).firstMatch
        XCTAssertTrue(paused.waitForExistence(timeout: timeout))
    }
}
