import XCTest

/// Search with no network: a search with no match says so and clears, and a word from a title finds the comic, whose
/// page it opens; a series is found by its own name. It keeps to the Library's filter and says so. Signed in, it looks
/// through the person's own comics too. A link opens its comic and is not searched for.
/// Matching, ranking and what the filter leaves are covered by the package's LibrarySearchTests, and what counts as an
/// address by its IncomingLinkTests.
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
    func testALinkInTheFieldOpensItsComicAndLeavesNothing() throws {
        continueAfterFailure = false
        let bundle = Bundle(for: SearchTabTests.self)
        let book = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "json"))
        let page = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "webp"))
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try libraryScenario(),
            "COMIC_UI_TEST_PUBLICATION": try String(contentsOf: book, encoding: .utf8),
            "COMIC_UI_TEST_ARTWORK": try Data(contentsOf: page).base64EncodedString()
        ])
        let search = app.tab("Search")
        XCTAssertTrue(search.waitToExist(timeout: 15))
        show(search)
        let field = app.searchFields.first, row = app.buttons["search.link"]
        XCTAssertTrue(field.waitToExist(timeout: 15))
        field.tapToType()
        field.typeText(SeriesScript.link("DSOriginalBird001"))
        XCTAssertTrue(waitUntil(row, isHittable: true), "The link is the one result.")
        XCTAssertEqual(row.label, "Open this comic")
        XCTAssertGreaterThanOrEqual(row.frame.height.rounded(), 44)
        let clear = app.buttons["search.clear"], count = app.staticTexts["search.count"]
        XCTAssertFalse(clear.exists || count.exists, "It is not searched for.")
        attachDesignScreenshot(app, named: "search-link")

        field.typeText("\n")
        assertReaderTitle("The Weaver and the Seventh Parrot", in: app, timeout: 30)
        let close = app.buttons["sharedLink.close"]
        XCTAssertTrue(waitUntil(close, isHittable: true))
        close.tap()
        waitForDismissal(of: close)
        XCTAssertTrue(app.staticTexts["Browse by style"].waitToExist(timeout: 15), "The field is empty again.")
        let kept = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "DSOriginalBird001")).first
        XCTAssertFalse(kept.exists, "The link is not under Recent.")

        // Somebody else's address is no title either.
        field.tapToType()
        field.typeText("https://example.com/a-page")
        let wrong = app.staticTexts["search.link.validation"]
        XCTAssertTrue(wrong.waitToExist(timeout: 15))
        XCTAssertEqual(wrong.label, "That isn’t a DreamStream comic link. Copy it again from the comic’s Share button.")
        XCTAssertFalse(row.exists || clear.exists || count.exists)
        attachDesignScreenshot(app, named: "search-link-wrong")
    }

    /// The comics in it have other names, so the series stands alone. Its page comes up over Search, which stays as it is.
    @MainActor
    func testASeriesIsFoundByItsNameAndLeadsToItsPage() throws {
        continueAfterFailure = false
        let environment = try SeriesScript.library(try libraryScenario())
        let app = launchApp(environment: environment)
        // The Library has read the series before the first letter.
        XCTAssertTrue(app.seriesShelfTitle.waitToExist(timeout: 30))
        show(app.tab("Search"))
        let field = app.searchFields.first, row = app.foundSeries(SeriesScript.series)
        XCTAssertTrue(field.waitToExist(timeout: 15))
        field.tapToType()
        field.typeText("moon")
        XCTAssertTrue(waitUntil(row, isHittable: true), "Part of its name finds the series.")
        XCTAssertEqual(row.label, "Moon Pirates, series, 3 issues")
        row.tap()
        let start = app.buttons["set.start"], close = app.buttons["sharedLink.close"]
        XCTAssertTrue(start.waitToExist(timeout: 30), "The row opens the series' own page.")
        close.tap()
        waitForDismissal(of: start)
        XCTAssertTrue(waitUntil(row, isHittable: true), "Close comes back to what was found.")
        XCTAssertEqual(field.value as? String, "moon", "The words stay.")
        let clear = app.buttons["search.clear"]
        XCTAssertFalse(clear.exists, "A series was found, so nothing says that no comics match.")
        XCTAssertFalse(app.staticTexts["search.count"].exists)

        field.tapToType()
        field.typeText("zebra")
        XCTAssertTrue(clear.waitToExist(timeout: 15))
        XCTAssertFalse(row.exists)
        clear.tap()
        let recent = app.buttons.matching(NSPredicate(format: "label == %@", "moon")).first
        XCTAssertTrue(waitUntil(recent, isHittable: true), "The search that led to the series is kept.")
        recent.tap()
        XCTAssertTrue(waitUntil(row, isHittable: true))
        field.tapToType()
        // Search on the keyboard puts it away.
        field.typeText("\n")
        XCTAssertTrue(comesTrue(within: 15) { app.keyboards.count == 0 })
        try auditShelves(of: app, named: "Search, a series")
        attachDesignScreenshot(app, named: "search-series")

        let large = launchApp(environment: environment.inTheDark, arguments: UITestLaunch.largestTextArguments)
        XCTAssertTrue(large.seriesShelfTitle.waitToExist(timeout: 30))
        show(large.tab("Search"))
        let largeField = large.searchFields.first, largeRow = large.foundSeries(SeriesScript.series)
        XCTAssertTrue(largeField.waitToExist(timeout: 15))
        largeField.tapToType()
        largeField.typeText("moon\n")
        XCTAssertTrue(waitUntil(largeRow, isHittable: true))
        XCTAssertTrue(isDark(large))
        XCTAssertGreaterThan(largeRow.frame.height, 160, "The cover stands over the words, which grow.")
        XCTAssertLessThanOrEqual(largeRow.frame.maxX, large.frame.maxX)
        attachDesignScreenshot(large, named: "search-series-largest-dark")
        // A comic of the series says which issue it is.
        largeField.tapToType()
        largeField.typeText("zebra\n")
        let largeClear = large.buttons["search.clear"]
        XCTAssertTrue(comesTrue(within: 15) { large.keyboards.count == 0 })
        bringCoverIntoReach(largeClear, in: large)
        largeClear.tap()
        largeField.tapToType()
        largeField.typeText("salt\n")
        let issue = large.libraryCover(SeriesScript.second)
        XCTAssertTrue(waitUntil(issue, isHittable: true))
        XCTAssertTrue(issue.label.contains("Issue 2 of Moon Pirates"), issue.label)
        XCTAssertLessThanOrEqual(issue.frame.maxX, large.frame.maxX)
        attachDesignScreenshot(large, named: "search-issue-largest-dark")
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
        let heading = app.staticTexts["Your latest comics"]
        XCTAssertTrue(heading.waitToExist(timeout: 15), "There is something to choose before the first letter.")
        let market = app.myComic(AccountScenario.marketID), lighthouse = app.myComic(AccountScenario.lighthouseID)
        XCTAssertTrue(market.waitToExist(timeout: 15))
        XCTAssertTrue(lighthouse.waitToExist(timeout: 15))
        XCTAssertLessThan(market.frame.minY, lighthouse.frame.minY,
                          "The comic that needs the person comes before one edited later.")
        attachDesignScreenshot(app, named: "search-my-comics-latest")

        let field = app.searchFields.first
        XCTAssertTrue(field.waitToExist(timeout: 15))
        field.tapToType()
        field.typeText("zebra")
        let clear = app.buttons["search.clear"]
        XCTAssertTrue(clear.waitToExist(timeout: 15), "Once the list has been read, a title it does not have says so.")
        XCTAssertTrue(app.staticTexts["No comics match “zebra”."].exists)
        clear.tap()
        XCTAssertTrue(heading.waitToExist(timeout: 15), "Clearing brings the latest comics back.")
        XCTAssertTrue(market.exists && lighthouse.waitToExist(timeout: 15))

        field.tapToType()
        field.typeText("market")
        waitForDismissal(of: lighthouse)
        XCTAssertTrue(market.waitToExist(timeout: 15), "Only the titles that match.")
        XCTAssertFalse(heading.exists)
        XCTAssertTrue(app.myComicNextStep(AccountScenario.marketID).exists, "The same card as on My comics.")
        XCTAssertTrue(app.myComicRead(AccountScenario.marketID).exists)
        attachDesignScreenshot(app, named: "search-my-comics")
    }

    @MainActor
    func testSearchKeepsToKidsFriendlyUntilAllComicsAreShown() throws {
        continueAfterFailure = false
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try filteredSearchScenario()])
        let library = app.tab("Library"), search = app.tab("Search")
        XCTAssertTrue(search.waitToExist(timeout: 15))
        show(search)
        let west = app.buttons.matching(identifier: FilteredSearch.west).first
        let nightInk = app.buttons["search.style.Night ink"], woodcut = app.buttons["search.style.Woodcut"]
        XCTAssertTrue(west.waitToExist(timeout: 15))
        XCTAssertTrue(nightInk.waitToExist(timeout: 15))
        let line = app.staticTexts["search.filter"]
        XCTAssertFalse(line.exists, "Nothing is left out, so nothing is said.")

        show(library)
        chooseKidsFriendly(in: app)
        show(search)
        XCTAssertTrue(line.waitToExist(timeout: 15), "Search says that it keeps to the Library's filter.")
        XCTAssertEqual(line.label, "Kids-friendly comics only")
        XCTAssertTrue(app.buttons["search.filter.showAll"].exists)
        XCTAssertTrue(woodcut.waitToExist(timeout: 15))
        XCTAssertFalse(nightInk.exists, "A style the filter leaves nothing of is not there.")
        XCTAssertFalse(west.exists, "Nor is an Original it leaves out.")
        try auditShelves(of: app, named: "Search, kids-friendly comics")
        attachDesignScreenshot(app, named: "search-kids-friendly")

        let field = app.searchFields.first
        field.tapToType()
        field.typeText("cinder\n")
        XCTAssertTrue(app.staticTexts["No kids-friendly comics match “cinder”."].waitToExist(timeout: 15))
        XCTAssertTrue(app.staticTexts["1 other comic does."].exists, "It says that the filter leaves one out.")
        XCTAssertTrue(app.buttons["search.clear"].exists)
        let showAll = app.buttons["search.showAll"]
        XCTAssertTrue(waitUntil(showAll, isHittable: true))
        try auditShelves(of: app, named: "Search, no kids-friendly comic")
        attachDesignScreenshot(app, named: "search-kids-friendly-none")

        showAll.tap()
        XCTAssertTrue(app.buttons.matching(identifier: FilteredSearch.cinder).first.waitToExist(timeout: 15),
                      "The comic takes the place of the message.")
        XCTAssertEqual(app.staticTexts["search.count"].label, "1 comic")
        XCTAssertEqual(field.value as? String, "cinder", "The words stay.")
        XCTAssertFalse(line.exists)
        show(library)
        let filter = libraryFilter(in: app)
        XCTAssertTrue(filter.waitToExist(timeout: 15))
        XCTAssertEqual(filter.value as? String, "All comics", "It is the Library's own filter.")
    }

    @MainActor
    func testFilteredSearchAtTheLargestTextSizeInTheDark() throws {
        continueAfterFailure = false
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try filteredSearchScenario()].inTheDark,
                            arguments: UITestLaunch.largestTextArguments)
        let search = app.tab("Search")
        XCTAssertTrue(search.waitToExist(timeout: 15))
        chooseKidsFriendly(in: app)
        show(search)
        let line = app.staticTexts["search.filter"], button = app.buttons["search.filter.showAll"]
        XCTAssertTrue(line.waitToExist(timeout: 15))
        XCTAssertTrue(waitUntil(button, isHittable: true))
        XCTAssertGreaterThanOrEqual(button.frame.minY, line.frame.maxY - 1, "The button stands under its line.")
        XCTAssertGreaterThan(line.frame.height, 40, "Both grow with the text size.")
        XCTAssertGreaterThanOrEqual(button.frame.height, 44)
        XCTAssertLessThanOrEqual(max(line.frame.maxX, button.frame.maxX), app.frame.maxX)
        XCTAssertTrue(isDark(app))
        attachDesignScreenshot(app, named: "search-kids-friendly-largest-dark")

        let field = app.searchFields.first
        field.tapToType()
        field.typeText("cinder\n")
        XCTAssertTrue(app.staticTexts["No kids-friendly comics match “cinder”."].waitToExist(timeout: 15))
        attachDesignScreenshot(app, named: "search-kids-friendly-none-largest-dark")
        let showAll = app.buttons["search.showAll"]
        bringCoverIntoReach(showAll, in: app)
        XCTAssertLessThanOrEqual(showAll.frame.maxX, app.frame.maxX)
        showAll.tap()
        let cinder = app.buttons.matching(identifier: FilteredSearch.cinder).first
        XCTAssertTrue(cinder.waitToExist(timeout: 15))
        XCTAssertLessThanOrEqual(cinder.frame.maxX, app.frame.maxX)
        attachDesignScreenshot(app, named: "search-results-largest-dark")
    }
}
