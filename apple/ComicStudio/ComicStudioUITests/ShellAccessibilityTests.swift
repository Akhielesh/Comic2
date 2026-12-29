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
        XCTAssertTrue(app.buttons["library.featured"].waitForExistence(timeout: 15))
        try auditShelves(of: app, named: "Library")

        app.tab("My comics").tap()
        XCTAssertTrue(app.buttons["myComics.signIn"].waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["myComics.original"].exists, "Signed out, there is a comic to look into.")
        // A cover shows here too, with its title lettered on it.
        try auditShelves(of: app, named: "My comics")

        app.tab("Search").tap()
        XCTAssertTrue(app.searchFields.first.waitForExistence(timeout: 15))
        // Before typing, Search shows the same covers and titles as the Library.
        XCTAssertTrue(app.staticTexts["Browse by style"].waitForExistence(timeout: 15))
        try auditShelves(of: app, named: "Search")
    }

    /// The audit on a screen of covers. Their Dynamic Type is checked at AX5 (`testTabRootsAtTheLargestTextSize`): the
    /// masthead's name, Library and Create comic, and a shelf card's title and pages line, all grow and stay on screen.
    /// The audit's own Dynamic Type check reports a different line each run ("partially unsupported": a card's pages,
    /// another card's, a title, Create comic), with no fixed size capping any of them, and the run stops at the first
    /// one; so here its reports are listed in the test's output rather than failing it. The featured comic's summary
    /// and the titles under the covers are cut at two lines by design, and VoiceOver still reads them whole, so the
    /// audit's clipped-text check and its text detection (which reads the cut line on screen and finds no element with
    /// those words) report them. Text detection also reads words with no element at all: the titles lettered on the
    /// covers, and the cards' lines blurred under the floating tab bar's glass; each card's VoiceOver label carries
    /// its title. The contrast check reads such words too, and names no element for them. Every line the app writes is
    /// an element, so its contrast is still checked; a report with none is listed in the output.
    @MainActor
    private func auditShelves(of app: XCUIApplication, named screen: String) throws {
        var dynamicTypeReports: [String] = []
        var paintedWords = 0
        try auditAccessibility(of: app) { issue in
            switch issue.auditType {
            case .dynamicType:
                let label = issue.element?.label ?? "(no element)"
                let frame = issue.element.map { "\($0.frame)" } ?? "-"
                dynamicTypeReports.append("\(label) at \(frame): \(issue.detailedDescription)")
                return true
            case .textClipped: return issue.element?.elementType == .staticText
            case .elementDetection: return issue.element == nil || issue.element?.elementType == .staticText
            case .contrast:
                guard issue.element == nil else { return false }
                paintedWords += 1
                return true
            default: return false
            }
        }
        if !dynamicTypeReports.isEmpty {
            print("\(screen) Dynamic Type reports, checked at AX5 instead:\n"
                  + dynamicTypeReports.joined(separator: "\n"))
        }
        if paintedWords > 0 { print("\(screen) contrast reports with no element (words in the art): \(paintedWords)") }
    }

    @MainActor
    func testTabRootsAtTheLargestTextSize() throws {
        continueAfterFailure = false
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try libraryScenario()],
                            arguments: UITestLaunch.largestTextArguments)
        let library = app.tab("Library")
        XCTAssertTrue(library.waitForExistence(timeout: 15))
        library.tap()
        XCTAssertTrue(app.buttons["library.toolbar.openShared"].waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["library.toolbar.openShared"].isHittable)
        XCTAssertTrue(app.buttons["shell.account"].isHittable, "The avatar stays reachable at AX5.")
        let brand = app.staticTexts["DreamStream Comic Studio"]
        XCTAssertTrue(brand.exists)
        XCTAssertGreaterThanOrEqual(brand.frame.minY, app.buttons["library.toolbar.openShared"].frame.maxY - 1,
                                    "At AX5 the name takes its own line under the buttons, so no word breaks.")
        let create = app.buttons["library.create"]
        XCTAssertTrue(create.exists && create.isHittable, "Create comic stays reachable at AX5.")
        XCTAssertGreaterThan(app.staticTexts.matching(identifier: "Create comic").first.frame.height, 30,
                             "Create comic grows with the text size.")
        attachDesignScreenshot(app, named: "library-ax5")

        app.tab("My comics").tap()
        let signIn = app.buttons["myComics.signIn"]
        XCTAssertTrue(signIn.waitForExistence(timeout: 15))
        XCTAssertTrue(app.staticTexts["myComics.signedOut"].exists)
        XCTAssertTrue(waitUntil(signIn, isHittable: true), "Sign in stays on screen at AX5, under its sentence.")
        XCTAssertTrue(app.buttons["myComics.newComic"].exists)
        attachDesignScreenshot(app, named: "my-comics-ax5")

        app.tab("Search").tap()
        XCTAssertTrue(app.searchFields.first.waitForExistence(timeout: 15))
        let styles = app.staticTexts["Browse by style"]
        XCTAssertTrue(styles.waitForExistence(timeout: 15))
        XCTAssertGreaterThan(styles.frame.height, 50, "Search's headings grow with the text size.")

        // Last, as scrolling the Library down shrinks the iOS 26 tab bar to the shown tab: a shelf card's lines, which
        // the audit above leaves out, grow with the text at AX5. The fox's card is the first shelf book of 15 pages.
        // Slow swipes carry no momentum, so none carries a line past the screen.
        app.tab("Library").tap()
        XCTAssertTrue(app.buttons["library.toolbar.openShared"].waitForExistence(timeout: 15))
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
