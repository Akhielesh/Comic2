import XCTest

/// The system accessibility audit on the three tab roots, and the largest text size (AX5) on each (M1 plan § 3.1,
/// critique 11). Full suite only.
final class ShellAccessibilityTests: XCTestCase {
    @MainActor
    func testTabRootsPassTheAccessibilityAudit() throws {
        continueAfterFailure = false
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try libraryScenario()])
        let library = app.tab("Library")
        XCTAssertTrue(library.waitToExist(timeout: 15))
        library.tap()
        XCTAssertTrue(app.buttons["library.featured"].waitToExist(timeout: 15))
        try auditShelves(of: app, named: "Library")

        app.tab("My comics").tap()
        XCTAssertTrue(app.buttons["myComics.signIn"].waitToExist(timeout: 15))
        XCTAssertTrue(app.buttons["myComics.original"].exists, "Signed out, there is a comic to look into.")
        // A cover shows here too, with its title lettered on it.
        try auditShelves(of: app, named: "My comics")

        app.tab("Search").tap()
        XCTAssertTrue(app.searchFields.first.waitToExist(timeout: 15))
        // Before typing, Search shows the same covers and titles as the Library.
        XCTAssertTrue(app.staticTexts["Browse by style"].waitToExist(timeout: 15))
        try auditShelves(of: app, named: "Search")
    }

    @MainActor
    func testTabRootsAtTheLargestTextSize() throws {
        continueAfterFailure = false
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try libraryScenario()],
                            arguments: UITestLaunch.largestTextArguments)
        let library = app.tab("Library")
        XCTAssertTrue(library.waitToExist(timeout: 15))
        library.tap()
        XCTAssertTrue(app.buttons["library.toolbar.openShared"].waitToExist(timeout: 15))
        XCTAssertTrue(app.buttons["library.toolbar.openShared"].isHittable)
        XCTAssertTrue(app.buttons["shell.account"].isHittable, "The avatar stays reachable at AX5.")
        let filter = app.buttons["library.more"]
        XCTAssertTrue(filter.isHittable, "The filter is in a menu beside the avatar.")
        XCTAssertEqual(filter.value as? String, "All comics")
        let name = app.staticTexts["library.title"]
        XCTAssertTrue(name.exists)
        XCTAssertGreaterThan(name.frame.height, 60, "The Library's name grows with the text size.")
        XCTAssertFalse(name.frame.insetBy(dx: 1, dy: 1).intersects(app.buttons["library.toolbar.openShared"].frame),
                       "At AX5 the name has room of its own, so no word breaks.")
        XCTAssertLessThanOrEqual(name.frame.maxX, app.frame.maxX)
        let create = app.buttons["library.create"]
        XCTAssertTrue(create.exists && create.isHittable, "New comic stays reachable at AX5.")
        XCTAssertGreaterThan(app.staticTexts.matching(identifier: "New comic").first.frame.height, 30,
                             "New comic grows with the text size.")
        XCTAssertLessThan(create.frame.maxY, app.frame.height * 0.45, "The first cover starts above the middle.")
        attachDesignScreenshot(app, named: "library-ax5")

        app.tab("My comics").tap()
        let signIn = app.buttons["myComics.signIn"]
        XCTAssertTrue(signIn.waitToExist(timeout: 15))
        XCTAssertTrue(app.staticTexts["myComics.signedOut"].exists)
        XCTAssertTrue(waitUntil(signIn, isHittable: true), "Sign in stays on screen at AX5, under its sentence.")
        XCTAssertTrue(app.buttons["myComics.newComic"].exists)
        XCTAssertGreaterThan(app.staticTexts["myComics.masthead"].frame.height, 72, "The name over it grows with the text.")
        attachDesignScreenshot(app, named: "my-comics-ax5")

        app.tab("Search").tap()
        XCTAssertTrue(app.searchFields.first.waitToExist(timeout: 15))
        let styles = app.staticTexts["Browse by style"]
        XCTAssertTrue(styles.waitToExist(timeout: 15))
        XCTAssertGreaterThan(styles.frame.height, 50, "Search's headings grow with the text size.")

        // Last, as scrolling the Library down shrinks the iOS 26 tab bar to the shown tab: a shelf card's lines, which
        // the audit above leaves out, grow with the text at AX5. The fox's card is the first shelf book of 15 pages.
        // Slow swipes carry no momentum, so none carries a line past the screen.
        app.tab("Library").tap()
        XCTAssertTrue(app.buttons["library.toolbar.openShared"].waitToExist(timeout: 15))
        let title = app.staticTexts.matching(identifier: "The Fox Who Borrowed Tomorrow").first
        let metadata = app.staticTexts.matching(identifier: "15 pages · Rated PG").first
        for _ in 0..<25 {
            if metadata.exists && app.frame.contains(metadata.frame) { break }
            app.swipeUp(velocity: .slow)
        }
        XCTAssertTrue(metadata.exists && app.frame.contains(metadata.frame),
                      "A shelf card's pages and rating show at AX5.")
        XCTAssertGreaterThan(metadata.frame.height, 30, "A shelf card's pages and rating grow with the text size.")
        XCTAssertTrue(title.exists, "The fox's card shows its title at AX5.")
        XCTAssertGreaterThan(title.frame.height, 60, "A shelf card's title grows with the text size.")
    }
}
