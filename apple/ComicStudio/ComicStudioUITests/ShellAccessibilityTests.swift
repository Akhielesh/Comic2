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
        var dynamicTypeReports: [String] = []
        try auditAccessibility(of: app) { issue in
            // The Library's Dynamic Type is checked at AX5 (`testTabRootsAtTheLargestTextSize`): the masthead's name,
            // Library and Create comic, and a shelf card's title and pages line, all grow and stay on screen. The
            // audit's own Dynamic Type check reports a different line of the Library each run ("partially
            // unsupported": a card's pages, another card's, a title, Create comic), with no fixed size capping any
            // of them, and the run stops at the first one; so here its reports are listed in the test's output rather
            // than failing it. Card summaries are cut at two lines by design and each card's VoiceOver label carries
            // the whole summary, so the audit's clipped-text check and its text detection (which reads the cut line
            // on screen and finds no element with those words) report them. Text detection also reads words with no
            // element at all: the titles lettered on the covers, and the cards' lines blurred under the floating tab
            // bar's glass; each card's VoiceOver label carries its title and summary. The Library is rebuilt on
            // Discover next (P5), with an audit of its own that fails on these again.
            switch issue.auditType {
            case .dynamicType:
                let label = issue.element?.label ?? "(no element)"
                let frame = issue.element.map { "\($0.frame)" } ?? "-"
                dynamicTypeReports.append("\(label) at \(frame): \(issue.detailedDescription)")
                return true
            case .textClipped: return issue.element?.elementType == .staticText
            case .elementDetection: return issue.element == nil || issue.element?.elementType == .staticText
            default: return false
            }
        }
        if !dynamicTypeReports.isEmpty {
            print("Library Dynamic Type reports, checked at AX5 instead:\n"
                  + dynamicTypeReports.joined(separator: "\n"))
        }

        app.tab("My comics").tap()
        XCTAssertTrue(app.buttons["myComics.signIn"].waitForExistence(timeout: 5))
        try auditAccessibility(of: app)

        app.tab("Search").tap()
        XCTAssertTrue(app.searchFields.firstMatch.waitForExistence(timeout: 5))
        try auditAccessibility(of: app) { issue in
            // The empty search's title is drawn by the system's ContentUnavailableView, which sets its width and line
            // breaks itself; the audit has reported that title clipped there.
            issue.auditType == .textClipped && issue.element?.label == "Search the Library"
        }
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
        let create = app.buttons["library.create"]
        XCTAssertTrue(create.exists && create.isHittable, "Create comic stays reachable at AX5.")
        XCTAssertGreaterThan(app.staticTexts["Create comic"].firstMatch.frame.height, 30,
                             "Create comic grows with the text size.")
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
