import XCTest

/// Read to me on a shared link: it starts on the page shown and leaves the screen to the page and its own bar, pauses,
/// goes along when the person turns the page (even to one with nothing to read) and ends with Stop reading. The link opens through the Debug launch route.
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
        XCTAssertTrue(readToMe.waitToExist(timeout: 30))
        XCTAssertEqual(readToMe.label, "Read to me")
        XCTAssertTrue(readToMe.isHittable)
        readToMe.tap()
        // Paused first: this is the last page, and the reading ends by itself if the simulator is slow to look.
        pauseReading(in: app, timeout: Self.wait)
        waitForDismissal(of: app.buttons["Page 2"])

        // Page 1 is withheld from the narrator: the reading rests there rather than ending. The book reads right to
        // left, so its right edge goes back.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.93, dy: 0.4)).tap()
        let withheld = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS %@", "This page is not shown")).first
        XCTAssertTrue(withheld.waitToExist(timeout: Self.wait))
        showReaderBars(on: "Page 1", in: app)
        let stop = app.buttons["readToMe.close"]
        XCTAssertTrue(stop.exists)
        XCTAssertEqual(stop.label, "Stop reading")
        XCTAssertFalse(app.buttons["reader.nextPage"].exists, "While it is read, the player has the buttons.")

        app.buttons["readToMe.nextPage"].tap()
        XCTAssertTrue(app.buttons["Page 2"].waitToExist(timeout: Self.wait))
        stop.tap()
        let offered = app.buttons.matching(identifier: "reader.readToMe")
            .matching(NSPredicate(format: "label == %@", "Read to me")).first
        XCTAssertTrue(offered.waitToExist(timeout: Self.wait))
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
        XCTAssertTrue(control.waitToExist(timeout: timeout))
        control.tap()
        let paused = app.buttons.matching(identifier: "readToMe.playPause")
            .matching(NSPredicate(format: "label == %@", "Play")).first
        XCTAssertTrue(paused.waitToExist(timeout: timeout))
    }
}
