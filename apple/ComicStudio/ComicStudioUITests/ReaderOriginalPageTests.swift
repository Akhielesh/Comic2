import XCTest

/// A Studio Original's lettered page in the native reader, from an offline projection of
/// server/assets/originals/parrots/book.json and its second page, then reading focus and back. The link opens through
/// the Debug launch route.
final class ReaderOriginalPageTests: XCTestCase {
    @MainActor
    func testReadStudioOriginalPage() throws {
        continueAfterFailure = false
        let bundle = Bundle(for: ReaderOriginalPageTests.self)
        let metadata = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "json"))
        let image = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "webp"))
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/DSOriginalBird001?p=2&lang=en",
                               publication: try String(contentsOf: metadata, encoding: .utf8),
                               artwork: try Data(contentsOf: image))
        assertReaderTitle("The Weaver and the Seventh Parrot", in: app)
        XCTAssertTrue(app.images["Page 2 artwork"].waitForExistence(timeout: 5))
        attachDesignScreenshot(app, named: "published-reader")
        let focus = app.buttons["reader.focus"]
        XCTAssertTrue(focus.waitForExistence(timeout: 5))
        focus.tap()
        let exitFocus = app.buttons.matching(identifier: "reader.focus")
            .matching(NSPredicate(format: "label == %@", "Exit reading focus")).firstMatch
        XCTAssertTrue(exitFocus.waitForExistence(timeout: 5))
        attachDesignScreenshot(app, named: "focused-page")
        exitFocus.tap()
        XCTAssertTrue(app.buttons["sharedLink.close"].waitForExistence(timeout: 5))
    }
}
