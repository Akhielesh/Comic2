import XCTest

/// Search with no network: a search with no match says so and clears, and a word from a title finds the comic, whose
/// page it opens. Signed in, it looks through the person's own comics too. Matching and ranking are covered by the
/// package's LibrarySearchTests.
final class SearchTabTests: XCTestCase {
    @MainActor
    func testSearchFindsAComicAndSaysWhenThereIsNone() throws {
        continueAfterFailure = false
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try libraryScenario()])
        let search = app.tab("Search")
        XCTAssertTrue(search.waitToExist(timeout: 15))
        show(search)
        XCTAssertTrue(app.staticTexts["Browse by style"].waitToExist(timeout: 15))
        XCTAssertFalse(app.segmentedControls.buttons["My comics"].exists, "Signed out, there is only the Library.")
        let field = app.searchFields.first
        XCTAssertTrue(field.waitToExist(timeout: 15))

        search.tap()
        let typedInto = app.descendants(matching: .any).matching(NSPredicate(format: "hasKeyboardFocus == 1")).first
        XCTAssertTrue(comesTrue(within: 15) { typedInto.exists && typedInto.frame.intersects(field.frame) },
                      "A second tap on Search is ready to type.")
        field.typeText("zebra")
        let clear = app.buttons["search.clear"]
        XCTAssertTrue(clear.waitToExist(timeout: 15), "A search with no match offers to clear it.")
        XCTAssertTrue(app.staticTexts["No comics match “zebra”."].exists)
        clear.tap()
        XCTAssertTrue(app.staticTexts["Browse by style"].waitToExist(timeout: 15))

        field.tapToType()
        field.typeText("PARROT\n")
        let result = app.buttons.matching(identifier: "library.comic.DSOriginalBird001").first
        XCTAssertTrue(result.waitToExist(timeout: 15), "A word from its title finds the comic, in any case.")
        XCTAssertTrue(waitUntil(result, isHittable: true))
        attachDesignScreenshot(app, named: "search-results")
        result.tap()
        XCTAssertTrue(app.buttons["comic.read"].waitToExist(timeout: 15))
    }

    @MainActor
    func testSomebodySignedInSearchesTheirOwnComics() throws {
        continueAfterFailure = false
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try AccountScenario.json(AccountScenario.comics),
                                          AccountScenario.accountKey: "signedIn"])
        let search = app.tab("Search")
        XCTAssertTrue(search.waitToExist(timeout: 15))
        show(search)
        let mine = app.segmentedControls.buttons["My comics"]
        XCTAssertTrue(mine.waitToExist(timeout: 15), "Signed in, Search offers both places.")
        mine.tap()
        let field = app.searchFields.first
        XCTAssertTrue(field.waitToExist(timeout: 15))
        field.tapToType()
        field.typeText("zebra")
        let clear = app.buttons["search.clear"]
        XCTAssertTrue(clear.waitToExist(timeout: 15), "Once the list has been read, a title it does not have says so.")
        XCTAssertTrue(app.staticTexts["No comics match “zebra”."].exists)
        clear.tap()
        XCTAssertTrue(app.staticTexts["Search your comics"].waitToExist(timeout: 15))

        field.tapToType()
        field.typeText("market")
        XCTAssertTrue(app.myComic(AccountScenario.marketID).waitToExist(timeout: 15))
        XCTAssertTrue(app.myComicNextStep(AccountScenario.marketID).exists, "The same card as on My comics.")
        XCTAssertTrue(app.myComicRead(AccountScenario.marketID).exists)
        XCTAssertFalse(app.myComic(AccountScenario.lighthouseID).exists, "Only the titles that match.")
        attachDesignScreenshot(app, named: "search-my-comics")
    }
}
