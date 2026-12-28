import XCTest

/// A Studio Original's lettered page in the native reader, from an offline projection of
/// server/assets/originals/parrots/book.json and its second page, then the page without the bars and back. The link opens through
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
        let artwork = app.descendants(matching: .any).matching(identifier: "Page 2 artwork").firstMatch
        XCTAssertTrue(artwork.waitForExistence(timeout: 15))
        attachDesignScreenshot(app, named: "published-reader")
        // A tap in the middle leaves the page alone on the screen; another brings the bars back.
        let close = app.buttons["sharedLink.close"]
        XCTAssertTrue(close.waitForExistence(timeout: 15))
        let middle = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        middle.tap()
        waitForDismissal(of: close)
        attachDesignScreenshot(app, named: "focused-page")
        middle.tap()
        XCTAssertTrue(close.waitForExistence(timeout: 15))
    }
}
