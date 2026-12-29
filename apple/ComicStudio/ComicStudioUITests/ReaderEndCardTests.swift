import XCTest

/// After the last page of a Studio Original: the End card with the next story from a scripted catalog, Read again, and
/// the way to the Library.
final class ReaderEndCardTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testTheEndLeadsToTheNextStoryAndBackToTheStart() throws {
        continueAfterFailure = false
        let bundle = Bundle(for: ReaderEndCardTests.self)
        let metadata = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "json"))
        let image = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "webp"))
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try libraryScenario(),
            UITestLaunch.openURLKey: "https://comics.dreamstreamstudio.ai/c/DSOriginalBird001?p=2&lang=en",
            "COMIC_UI_TEST_PUBLICATION": try String(contentsOf: metadata, encoding: .utf8),
            "COMIC_UI_TEST_ARTWORK": try Data(contentsOf: image).base64EncodedString()
        ])
        let next = app.buttons["reader.nextPage"]
        XCTAssertTrue(next.waitForExistence(timeout: 30))
        next.tap()

        let end = app.descendants(matching: .any).matching(identifier: "reader.end").first
        XCTAssertTrue(end.waitForExistence(timeout: Self.wait))
        let story = app.buttons["reader.end.next"]
        XCTAssertTrue(story.waitForExistence(timeout: Self.wait))
        XCTAssertTrue(story.label.hasPrefix("Next: "), "The card names the next story.")
        XCTAssertFalse(next.isEnabled, "Nothing comes after the End card.")

        let again = app.buttons["reader.end.readAgain"]
        XCTAssertTrue(again.waitForExistence(timeout: Self.wait))
        again.tap()
        XCTAssertTrue(app.buttons["Page 2"].waitForExistence(timeout: Self.wait), "The fixture's first page is page 2.")
    }

    /// Opened from Search, the comic is not over the Library, and that is where the button says it goes.
    @MainActor
    func testMoreFromTheLibraryGoesToTheLibrary() throws {
        continueAfterFailure = false
        let bundle = Bundle(for: ReaderEndCardTests.self)
        let metadata = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "json"))
        let image = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "webp"))
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try libraryScenario(),
            "COMIC_UI_TEST_PUBLICATION": try String(contentsOf: metadata, encoding: .utf8),
            "COMIC_UI_TEST_ARTWORK": try Data(contentsOf: image).base64EncodedString()
        ])
        let search = app.tab("Search")
        XCTAssertTrue(search.waitForExistence(timeout: Self.wait))
        search.tap()
        let field = app.searchFields.first
        XCTAssertTrue(field.waitForExistence(timeout: Self.wait))
        field.tap()
        field.typeText("parrot\n")
        let result = app.buttons.matching(identifier: "library.comic.DSOriginalBird001").first
        XCTAssertTrue(result.waitForExistence(timeout: Self.wait))
        XCTAssertTrue(waitUntil(result, isHittable: true))
        result.tap()
        let read = app.buttons["comic.read"]
        XCTAssertTrue(read.waitForExistence(timeout: Self.wait))
        XCTAssertTrue(waitUntil(read, isHittable: true))
        read.tap()

        let next = app.buttons["reader.nextPage"]
        XCTAssertTrue(next.waitForExistence(timeout: Self.wait))
        next.tap()
        let more = app.buttons["reader.end.library"]
        XCTAssertTrue(more.waitForExistence(timeout: Self.wait))
        if !more.isHittable { app.swipeUp(velocity: .slow) }
        more.tap()
        waitForDismissal(of: next)
        let library = app.tab("Library")
        XCTAssertTrue(library.waitForExistence(timeout: Self.wait))
        XCTAssertTrue(waitUntil(library, isHittable: true))
        XCTAssertTrue(library.isSelected, "It goes to the Library, not back to Search.")
    }
}
