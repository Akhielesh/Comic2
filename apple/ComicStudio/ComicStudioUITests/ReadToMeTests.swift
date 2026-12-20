import XCTest

/// Read to Me on a shared link: the button plays page 2's recorded line, stops when the page turns to a page the
/// narrator may not read, and comes back on page 2. The link opens through the Debug launch route.
final class ReadToMeTests: XCTestCase {
    @MainActor
    func testReadToMeFollowsTheCurrentPage() throws {
        continueAfterFailure = false
        let bundle = Bundle(for: ReadToMeTests.self)
        let wav = try XCTUnwrap(bundle.url(forResource: "silent-cast-line", withExtension: "wav"))
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=2&lang=hi",
                               publication: try bilingualStoryFixture(withCastRecording: true),
                               audio: try Data(contentsOf: wav))
        let readToMe = app.buttons["reader.readToMe"]
        XCTAssertTrue(readToMe.waitForExistence(timeout: 10))
        XCTAssertEqual(readToMe.label, "Read to Me")
        XCTAssertTrue(readToMe.isHittable)
        readToMe.tap()
        let playing = app.buttons.matching(identifier: "reader.readToMe")
            .matching(NSPredicate(format: "label == %@", "Stop reading")).firstMatch
        XCTAssertTrue(playing.waitForExistence(timeout: 5))

        app.buttons["Previous page"].tap()
        XCTAssertTrue(app.buttons["Page 1"].waitForExistence(timeout: 5))
        XCTAssertFalse(readToMe.exists)

        app.buttons["Next page"].tap()
        XCTAssertTrue(app.buttons["Page 2"].waitForExistence(timeout: 5))
        XCTAssertTrue(readToMe.waitForExistence(timeout: 5))
        XCTAssertEqual(readToMe.label, "Read to Me")
        XCTAssertTrue(readToMe.isEnabled)
    }
}
