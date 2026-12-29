import XCTest

/// From the Library's shelves into a comic, with no network: a cover opens the comic's page, Read opens the reader over
/// it, and Continue reading goes straight to the saved page. The catalog is LibraryOriginalsScenario.json, the comic
/// itself the Seventh Parrot fixture, and the saved pages COMIC_UI_TEST_READING ({"<slug>": page}, Debug simulator
/// builds only).
final class LibraryBrowseTests: XCTestCase {
    private let parrot = "library.comic.DSOriginalBird001"

    @MainActor
    func testACoverOpensTheComicsPageAndReadOpensTheReader() throws {
        continueAfterFailure = false
        let app = try launchLibrary()
        let cover = app.buttons.matching(identifier: parrot).first
        bringIntoReach(cover, in: app)
        cover.tap()

        let read = app.buttons["comic.read"]
        XCTAssertTrue(read.waitForExistence(timeout: 15), "A cover opens the comic's page.")
        XCTAssertTrue(app.staticTexts["comic.title"].exists)
        XCTAssertTrue(app.buttons["comic.share"].waitForExistence(timeout: 15), "Share is in the bar.")
        attachDesignScreenshot(app, named: "comic-page")
        read.tap()
        // The comic's page has the same title, so the reader's own controls show that the comic opened; they come only
        // with its pages.
        XCTAssertTrue(app.buttons["reader.nextPage"].waitForExistence(timeout: 15), "Read opens the comic in the reader.")
        let close = app.buttons["sharedLink.close"]
        XCTAssertTrue(close.waitForExistence(timeout: 15))
        close.tap()
        XCTAssertTrue(waitUntil(read, isHittable: true), "Closing the reader comes back to the comic's page.")
    }

    @MainActor
    func testContinueReadingShowsTheSavedPageAndOpensTheReader() throws {
        continueAfterFailure = false
        let app = try launchLibrary(environment: ["COMIC_UI_TEST_READING": #"{"DSOriginalBird001": 2}"#])
        let heading = app.staticTexts["Continue reading"]
        XCTAssertTrue(heading.waitForExistence(timeout: 15))
        XCTAssertLessThan(heading.frame.minY, app.buttons["library.featured"].frame.minY,
                          "The comic someone is in the middle of comes before the featured one.")
        XCTAssertTrue(app.staticTexts["Page 2 of 20"].exists)
        // Continue reading is above the Originals, so its card is the first of the two.
        let cover = app.buttons.matching(identifier: parrot).first
        bringIntoReach(cover, in: app)
        cover.tap()
        assertReaderTitle("The Weaver and the Seventh Parrot", in: app, timeout: 15)
        // The comic's own page has the same title; the reader's controls show that the comic itself opened.
        XCTAssertTrue(app.buttons["reader.nextPage"].waitForExistence(timeout: 15))
    }

    @MainActor
    private func launchLibrary(environment: [String: String] = [:]) throws -> XCUIApplication {
        let bundle = Bundle(for: LibraryBrowseTests.self)
        let book = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "json"))
        let page = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "webp"))
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try libraryScenario(),
            "COMIC_UI_TEST_PUBLICATION": try String(contentsOf: book, encoding: .utf8),
            "COMIC_UI_TEST_ARTWORK": try Data(contentsOf: page).base64EncodedString()
        ].merging(environment) { _, new in new })
        let library = app.tab("Library")
        XCTAssertTrue(library.waitForExistence(timeout: 15))
        library.tap()
        XCTAssertTrue(app.buttons["library.featured"].waitForExistence(timeout: 15))
        return app
    }

    /// Scrolls until the middle of `element` is clear of the tab bar. Slow swipes carry no momentum.
    @MainActor
    private func bringIntoReach(_ element: XCUIElement, in app: XCUIApplication,
                                file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: 15), file: file, line: line)
        for _ in 0..<8 {
            if element.frame.midY < app.frame.maxY - 160 && element.isHittable { return }
            app.swipeUp(velocity: .slow)
        }
        XCTAssertTrue(element.isHittable, "The cover never came into reach.", file: file, line: line)
    }
}
