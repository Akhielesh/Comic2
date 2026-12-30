import XCTest

/// A picture book opens with Read to me's bar ready: it says nothing before Play, and once it was closed the comic opens
/// without it.
final class ReadToMeReadyTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testAPictureBookOpensReadyToBeReadUntilItsBarIsClosed() throws {
        continueAfterFailure = false
        let book = try parrotBook { document in
            var format = document["format"] as? [String: Any] ?? [:]
            format["kind"] = "storybook"
            document["format"] = format
        }
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try libraryScenario(),
            "COMIC_UI_TEST_PUBLICATION": book,
            "COMIC_UI_TEST_ARTWORK": twoPanelArtwork().base64EncodedString()
        ])
        let comic = app.buttons.matching(identifier: "library.comic.DSOriginalBird001").first
        bringCoverIntoReach(comic, in: app)
        comic.tap()
        let read = app.buttons["comic.read"]
        XCTAssertTrue(waitUntil(read, isHittable: true))
        read.tap()

        let play = app.buttons["readToMe.playPause"]
        XCTAssertTrue(play.waitToExist(timeout: 30), "The bar opens with a picture book.")
        XCTAssertFalse(comesTrue(within: 5) { play.label != "Play" }, "Nothing is read before Play.")
        XCTAssertTrue(app.buttons["Page 2"].exists, "The reader's own bars stay while it waits.")
        attachDesignScreenshot(app, named: "read-to-me-ready")

        app.buttons["readToMe.close"].tap()
        waitForDismissal(of: play)
        XCTAssertTrue(app.buttons["reader.readToMe"].waitToExist(timeout: Self.wait), "It can still be asked for.")

        let close = app.buttons["sharedLink.close"]
        XCTAssertTrue(waitUntil(close, isHittable: true))
        close.tap()
        waitForDismissal(of: close)
        XCTAssertTrue(waitUntil(read, isHittable: true))
        read.tap()
        XCTAssertTrue(app.buttons["reader.readToMe"].waitToExist(timeout: 30))
        XCTAssertFalse(comesTrue(within: 5) { play.exists }, "Closed once, the bar stays away.")
    }
}
