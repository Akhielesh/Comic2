import XCTest

/// A comic that was read stays readable without a connection, until the server says that it is gone. Each launch goes on
/// with the copies of the one before it (COMIC_UI_TEST_OFFLINE_COPIES), and COMIC_UI_TEST_NETWORK `none` has no
/// connection; both are Debug simulator seams. The comic is the Seventh Parrot fixture.
final class OfflineReadingTests: XCTestCase {
    private let link = "https://comics.dreamstreamstudio.ai/c/DSOriginalBird001?p=2&lang=en"
    private let title = "The Weaver and the Seventh Parrot"

    @MainActor
    func testAComicThatWasReadOpensWithoutAConnectionUntilItIsWithdrawn() throws {
        continueAfterFailure = false
        let bundle = Bundle(for: OfflineReadingTests.self)
        let book = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "json"))
        let page = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "webp"))

        var app = open([
            "COMIC_UI_TEST_OFFLINE_COPIES": "fresh",
            "COMIC_UI_TEST_PUBLICATION": try String(contentsOf: book, encoding: .utf8),
            "COMIC_UI_TEST_ARTWORK": try Data(contentsOf: page).base64EncodedString()
        ])
        assertReaderTitle(title, in: app, timeout: 15)
        XCTAssertTrue(artwork(in: app).waitForExistence(timeout: 15))
        // Turned to the end, the page before it has long been written down.
        app.buttons["reader.nextPage"].tap()
        let end = app.descendants(matching: .any).matching(identifier: "reader.end").first
        XCTAssertTrue(end.waitForExistence(timeout: 15))
        app.terminate()

        app = open(["COMIC_UI_TEST_OFFLINE_COPIES": "keep", "COMIC_UI_TEST_NETWORK": "none"])
        assertReaderTitle(title, in: app, timeout: 15)
        XCTAssertTrue(artwork(in: app).waitForExistence(timeout: 15), "The page that was read is there offline.")
        attachDesignScreenshot(app, named: "offline-reader")
        app.terminate()

        app = open(["COMIC_UI_TEST_OFFLINE_COPIES": "keep", "COMIC_UI_TEST_PUBLICATION": "gone"])
        XCTAssertTrue(app.staticTexts["This comic isn’t available any more."].waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["Go to the Library"].exists)
        XCTAssertFalse(app.buttons["Enter another link"].exists, "Nobody typed this one.")
        app.terminate()

        app = open(["COMIC_UI_TEST_OFFLINE_COPIES": "keep", "COMIC_UI_TEST_NETWORK": "none"])
        XCTAssertTrue(app.buttons["Try again"].waitForExistence(timeout: 15), "Its copy was removed with it.")
        XCTAssertTrue(app.staticTexts["You’re offline"].exists, "The reader says why it does not open.")
        XCTAssertFalse(artwork(in: app).exists)
    }

    @MainActor
    private func open(_ environment: [String: String]) -> XCUIApplication {
        launchApp(environment: environment.merging([UITestLaunch.openURLKey: link]) { own, _ in own })
    }

    @MainActor
    private func artwork(in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: "Page 2 artwork").first
    }
}
