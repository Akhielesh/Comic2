import XCTest

/// The system accessibility audit on the three tab roots, and the largest text size (AX5) on each (M1 plan § 3.1,
/// critique 11). Full suite only.
final class ShellAccessibilityTests: XCTestCase {
    /// A Library card's pages-and-rating line, as `DreamStreamLibrary.metadata(_:)` writes it.
    private static let bookMetadata = #"^(\d+ pages? · )?Rated \S+$"#
    @MainActor
    func testTabRootsPassTheAccessibilityAudit() throws {
        continueAfterFailure = false
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try libraryScenario()])
        let library = app.tab("Library")
        XCTAssertTrue(library.waitForExistence(timeout: 15))
        library.tap()
        XCTAssertTrue(app.buttons["library.featured"].waitForExistence(timeout: 10))
        try auditAccessibility(of: app) { issue in
            // The masthead's "Library" scales with Dynamic Type through @ScaledMetric (a fixed design size the system
            // scales), which the audit does not recognise as a text style; shelf summaries are cut at two lines by
            // design and each cover's VoiceOver label carries the whole summary. A card's pages-and-rating line is
            // reported only on the shelf card just above the floating tab bar, never on the featured card's line in
            // the same font: the audit grows the text in place, which pushes that card's line under the bar. That
            // line is checked apart at AX5 (`testTabRootsAtTheLargestTextSize`). The Library is rebuilt on Discover
            // next (P5), with its own audit.
            switch issue.auditType {
            case .dynamicType:
                guard let label = issue.element?.label else { return false }
                return label == "Library" || label.range(of: Self.bookMetadata, options: .regularExpression) != nil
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

        // Last, as scrolling the Library down shrinks the iOS 26 tab bar to the shown tab: a shelf card's
        // pages-and-rating line, which the audit above leaves out, grows with the text at AX5. The fox's card is the
        // first shelf book of 15 pages. Slow swipes carry no momentum, so none carries the line past the screen.
        app.tab("Library").tap()
        XCTAssertTrue(app.buttons["library.toolbar.openShared"].waitForExistence(timeout: 5))
        let metadata = app.staticTexts["15 pages · Rated PG"].firstMatch
        for _ in 0..<25 {
            if metadata.exists && app.frame.contains(metadata.frame) { break }
            app.swipeUp(velocity: .slow)
        }
        XCTAssertTrue(metadata.exists && app.frame.contains(metadata.frame),
                      "A shelf card's pages and rating show at AX5.")
        XCTAssertGreaterThan(metadata.frame.height, 30, "A shelf card's pages and rating grow with the text size.")
    }
}
