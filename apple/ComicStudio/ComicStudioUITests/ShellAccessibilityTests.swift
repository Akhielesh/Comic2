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
        try auditAccessibility(of: app) { issue in
            // The masthead's "Library" scales with Dynamic Type through @ScaledMetric (a fixed design size the system
            // scales), which the audit does not recognise as a text style; shelf summaries are cut at two lines by
            // design and each cover's VoiceOver label carries the whole summary. The Library is rebuilt on Discover
            // next (P5), with its own audit.
            switch issue.auditType {
            case .dynamicType: return issue.element?.label == "Library"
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
    }
}
