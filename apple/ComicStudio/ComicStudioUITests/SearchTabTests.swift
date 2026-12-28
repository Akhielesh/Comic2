import XCTest

/// Search with no network: a search with no match says so and clears, and a word from a title finds the comic, whose
/// page it opens. Matching and ranking are covered by the package's LibrarySearchTests.
final class SearchTabTests: XCTestCase {
    @MainActor
    func testSearchFindsAComicAndSaysWhenThereIsNone() throws {
        continueAfterFailure = false
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try libraryScenario()])
        let search = app.tab("Search")
        XCTAssertTrue(search.waitForExistence(timeout: 15))
        search.tap()
        XCTAssertTrue(app.staticTexts["Browse by style"].waitForExistence(timeout: 15))
        let field = app.searchFields.first
        XCTAssertTrue(field.waitForExistence(timeout: 15))

        field.tap()
        field.typeText("zebra")
        let clear = app.buttons["search.clear"]
        XCTAssertTrue(clear.waitForExistence(timeout: 15), "A search with no match offers to clear it.")
        XCTAssertTrue(app.staticTexts["No comics match “zebra”."].exists)
        clear.tap()
        XCTAssertTrue(app.staticTexts["Browse by style"].waitForExistence(timeout: 15))

        field.tap()
        field.typeText("PARROT\n")
        let result = app.buttons.matching(identifier: "library.comic.DSOriginalBird001").first
        XCTAssertTrue(result.waitForExistence(timeout: 15), "A word from its title finds the comic, in any case.")
        XCTAssertTrue(waitUntil(result, isHittable: true))
        attachDesignScreenshot(app, named: "search-results")
        result.tap()
        XCTAssertTrue(app.buttons["comic.read"].waitForExistence(timeout: 15))
    }
}
