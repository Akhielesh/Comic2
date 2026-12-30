import XCTest

/// Search on iPad under the Library's Kids-friendly filter, before typing, with no match and with a result: the
/// accessibility audit on each, and each again at the largest text size in the dark. The comics are `FilteredSearch`.
final class SearchiPadTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testFilteredSearchPassesTheAuditAndGrowsWithTheText() throws {
        continueAfterFailure = false
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try filteredSearchScenario()])
        let line = app.staticTexts["search.filter"], button = app.buttons["search.filter.showAll"]
        openFilteredSearch(in: app)
        XCTAssertTrue(app.buttons["search.style.Woodcut"].waitToExist(timeout: Self.wait))
        XCTAssertLessThan(button.frame.minY, line.frame.maxY, "In a wide window the button stands beside its line.")
        XCTAssertFalse(app.buttons.matching(identifier: FilteredSearch.west).first.exists)
        try audit(app, below: line, named: "Search on iPad")
        attachDesignScreenshot(app, named: "ipad-search-kids-friendly")
        search(for: "cinder", in: app)
        try audit(app, below: line, named: "Search on iPad, no kids-friendly comic")
        attachDesignScreenshot(app, named: "ipad-search-kids-friendly-none")
        showAllComics(in: app)
        try audit(app, below: app.staticTexts["search.count"], named: "Search on iPad, a result")
        attachDesignScreenshot(app, named: "ipad-search-results")

        let large = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try filteredSearchScenario()].inTheDark,
                              arguments: UITestLaunch.largestTextArguments)
        openFilteredSearch(in: large)
        let largeLine = large.staticTexts["search.filter"], largeButton = large.buttons["search.filter.showAll"]
        XCTAssertGreaterThanOrEqual(largeButton.frame.minY, largeLine.frame.maxY - 1,
                                    "At this size the button stands under its line.")
        XCTAssertTrue(isDark(large))
        attachDesignScreenshot(large, named: "ipad-search-kids-friendly-largest-dark")
        search(for: "cinder", in: large)
        attachDesignScreenshot(large, named: "ipad-search-kids-friendly-none-largest-dark")
        showAllComics(in: large)
        attachDesignScreenshot(large, named: "ipad-search-results-largest-dark")
    }

    /// From the Library, where the app starts.
    @MainActor
    private func openFilteredSearch(in app: XCUIApplication) {
        chooseKidsFriendly(in: app)
        tapWhatIsNamed("Search", in: app)
        XCTAssertTrue(app.buttons["search.filter.showAll"].waitToExist(timeout: Self.wait))
        // The rows under it exist only near the screen, and at the largest text size they are far below it.
        XCTAssertTrue(app.staticTexts["Browse by style"].waitToExist(timeout: Self.wait))
        XCTAssertTrue(app.searchFields.first.waitToExist(timeout: Self.wait), "Search opens with its field, not a button for it.")
    }

    @MainActor
    private func search(for words: String, in app: XCUIApplication) {
        let field = app.searchFields.first
        XCTAssertTrue(field.waitToExist(timeout: Self.wait))
        field.tapToType()
        field.typeText(words + "\n")
        XCTAssertTrue(app.staticTexts["No kids-friendly comics match “\(words)”."].waitToExist(timeout: Self.wait))
    }

    @MainActor
    private func showAllComics(in app: XCUIApplication) {
        let showAll = app.buttons["search.showAll"]
        bringCoverIntoReach(showAll, in: app)
        showAll.tap()
        XCTAssertTrue(app.buttons.matching(identifier: FilteredSearch.cinder).first.waitToExist(timeout: Self.wait))
    }

    /// What lies above `first` is iPadOS's own: the tabs, the sidebar's button and the field.
    @MainActor
    private func audit(_ app: XCUIApplication, below first: XCUIElement, named screen: String) throws {
        let top = first.frame.minY
        try auditShelves(of: app, named: screen, alsoSkipping: { issue in
            guard let element = issue.element else { return false }
            return element.frame.maxY <= top
        })
    }
}
