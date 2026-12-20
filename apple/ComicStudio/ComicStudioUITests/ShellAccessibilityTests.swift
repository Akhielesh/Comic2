import XCTest

/// The system accessibility audit on the three tab roots, and the largest text size (AX5) on each (M1 plan § 3.1,
/// critique 11). Full suite only.
final class ShellAccessibilityTests: XCTestCase {
    @MainActor
    func testTabRootsPassTheAccessibilityAudit() throws {
        continueAfterFailure = false
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try libraryScenario()])
        let library = app.tab("Library")
        XCTAssertTrue(library.waitForExistence(timeout: 15))
        library.tap()
        XCTAssertTrue(app.buttons["library.featured"].waitForExistence(timeout: 10))
        let shelves = app.staticTexts["Studio Originals"]
        XCTAssertTrue(shelves.waitForExistence(timeout: 10))
        let shelvesTop = shelves.frame.minY
        try auditAccessibility(of: app) { issue in
            // The masthead's "Library" scales with Dynamic Type through @ScaledMetric (a fixed design size the system
            // scales), which the audit does not recognise as a text style; shelf summaries are cut at two lines by
            // design and each cover's VoiceOver label carries the whole summary. The audit's Dynamic Type check
            // reports a different line of the shelf cards each run (a card's pages, then another's, then a title),
            // and never the featured card's lines in the same fonts: each shelf card is one combined button whose
            // lines sit just above the floating tab bar, which the audit grows the text under. The shelf cards'
            // lines are checked apart at AX5 (`testTabRootsAtTheLargestTextSize`). The Library is rebuilt on
            // Discover next (P5), with its own audit.
            switch issue.auditType {
            case .dynamicType:
                guard let element = issue.element else { return false }
                return element.label == "Library" || element.frame.minY >= shelvesTop
            case .textClipped: return issue.element?.elementType == .staticText
            default: return false
            }
        }

        app.tab("My comics").tap()
        XCTAssertTrue(app.buttons["myComics.signIn"].waitForExistence(timeout: 5))
        try auditAccessibility(of: app)

        app.tab("Search").tap()
        XCTAssertTrue(app.searchFields.firstMatch.waitForExistence(timeout: 5))
        try auditAccessibility(of: app)
    }

    @MainActor
    func testTabRootsAtTheLargestTextSize() throws {
        continueAfterFailure = false
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try libraryScenario()],
                            arguments: UITestLaunch.largestTextArguments)
        let library = app.tab("Library")
        XCTAssertTrue(library.waitForExistence(timeout: 15))
        library.tap()
        XCTAssertTrue(app.buttons["library.toolbar.openShared"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["library.toolbar.openShared"].isHittable)
        XCTAssertTrue(app.buttons["shell.account"].isHittable, "The avatar stays reachable at AX5.")
        let brand = app.staticTexts["DreamStream Comic Studio"]
        XCTAssertTrue(brand.exists)
        XCTAssertGreaterThanOrEqual(brand.frame.minY, app.buttons["library.toolbar.openShared"].frame.maxY - 1,
                                    "At AX5 the name takes its own line under the buttons, so no word breaks.")
        attachDesignScreenshot(app, named: "library-ax5")

        app.tab("My comics").tap()
        let signIn = app.buttons["myComics.signIn"]
        XCTAssertTrue(signIn.waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["myComics.signedOut"].exists)
        XCTAssertTrue(waitUntil(signIn, isHittable: true), "Sign in stays on screen at AX5, under its sentence.")
        XCTAssertTrue(app.buttons["myComics.newComic"].exists)
        attachDesignScreenshot(app, named: "my-comics-ax5")

        app.tab("Search").tap()
        XCTAssertTrue(app.searchFields.firstMatch.waitForExistence(timeout: 5))

        // Last, as scrolling the Library down shrinks the iOS 26 tab bar to the shown tab: a shelf card's lines, which
        // the audit above leaves out, grow with the text at AX5. The fox's card is the first shelf book of 15 pages.
        // Slow swipes carry no momentum, so none carries a line past the screen.
        app.tab("Library").tap()
        XCTAssertTrue(app.buttons["library.toolbar.openShared"].waitForExistence(timeout: 5))
        let title = app.staticTexts["The Fox Who Borrowed Tomorrow"].firstMatch
        let metadata = app.staticTexts["15 pages · Rated PG"].firstMatch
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
