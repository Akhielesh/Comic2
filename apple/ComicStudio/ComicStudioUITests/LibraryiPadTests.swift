import XCTest

/// The Library and the reader on iPad, with no network: facing pages when it is turned on its side, the account sheet and
/// a comic's menu, and the accessibility audit. The catalog is LibraryOriginalsScenario.json, the comic the Seventh
/// Parrot fixture. The Library is the tab the app starts on, so no test looks for the tab bar, which iPadOS draws along
/// the top.
final class LibraryiPadTests: XCTestCase {
    private static let wait: TimeInterval = 15
    private let parrot = "library.comic.DSOriginalBird001"

    @MainActor
    func testTheReaderShowsFacingPagesInLandscapeAndOnePageInPortrait() throws {
        continueAfterFailure = false
        let app = try launchLibrary()
        attachDesignScreenshot(app, named: "ipad-library")
        let cover = app.buttons.matching(identifier: parrot).first
        bringCoverIntoReach(cover, in: app)
        cover.tap()
        let read = app.buttons["comic.read"]
        XCTAssertTrue(waitUntil(read, isHittable: true), "A cover opens the comic's page.")
        read.tap()

        let next = app.buttons["reader.nextPage"]
        XCTAssertTrue(next.waitToExist(timeout: 30), "Read opens the comic in the reader.")
        // An earlier run on this simulator may have left the comic further on.
        let previous = app.buttons["reader.previousPage"]
        for _ in 0..<6 where previous.isEnabled { previous.tap() }
        assertPages([1], in: app)
        next.tap()
        assertPages([2], in: app)

        XCUIDevice.shared.orientation = .landscapeLeft
        XCTAssertTrue(comesTrue(within: 30) { app.frame.width > app.frame.height })
        assertPages([2, 3], in: app)
        XCTAssertTrue(waitUntil(next, isHittable: true))
        next.tap()
        assertPages([4, 5], in: app)
        XCTAssertGreaterThanOrEqual(artwork(of: 5, in: app).frame.minX, artwork(of: 4, in: app).frame.maxX - 1,
                                    "The pages face each other in reading order.")
        attachDesignScreenshot(app, named: "ipad-facing-pages")

        XCUIDevice.shared.orientation = .portrait
        XCTAssertTrue(comesTrue(within: 30) { app.frame.width < app.frame.height })
        assertPages([4], in: app)
        XCTAssertTrue(waitUntil(next, isHittable: true))
        next.tap()
        assertPages([5], in: app)
    }

    @MainActor
    func testTheAccountSheetAndAComicsMenuOpenAndClose() throws {
        continueAfterFailure = false
        let app = try launchLibrary()
        let account = app.buttons.matching(identifier: "shell.account").first
        XCTAssertTrue(waitUntil(account, isHittable: true))
        account.tap()
        let done = app.buttons["account.done"]
        XCTAssertTrue(waitUntil(done, isHittable: true))
        done.tap()
        waitForDismissal(of: done)

        let cover = app.buttons.matching(identifier: parrot).first
        bringCoverIntoReach(cover, in: app)
        cover.press(forDuration: 1.2)
        XCTAssertTrue(app.comicMenuItem("comic.openWindow", named: "Open in New Window").waitToExist(timeout: Self.wait),
                      "An iPad shows several windows, so a comic can have one of its own.")
        attachDesignScreenshot(app, named: "ipad-comic-menu")
        let hide = reportOrHideItem("comic.hide", named: "Hide this comic", in: app)
        // The margin beside the shelves: a tap there closes the menu and does nothing else. Where the first one closes
        // only the step further in, a second one closes the rest.
        for _ in 0..<2 {
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.985, dy: 0.5)).tap()
            if waitUntil(cover, isHittable: true, timeout: 5) { break }
        }
        waitForDismissal(of: hide)
        XCTAssertTrue(waitUntil(cover, isHittable: true), "The Library is as it was.")
    }

    @MainActor
    func testTheLibraryPassesTheAccessibilityAudit() throws {
        continueAfterFailure = false
        let app = try launchLibrary()
        // The Library is at its top, so what is above its name is the bar: iPadOS's own tabs and sidebar button, and
        // three buttons of ours, which are looked at.
        let ours: Set = ["library.filter", "library.create", "shell.account"]
        for name in ours { XCTAssertTrue(app.buttons.matching(identifier: name).first.isHittable, name) }
        let name = app.staticTexts["library.title"].frame.minY
        try auditShelves(of: app, named: "Library on iPad", alsoSkipping: { issue in
            guard let element = issue.element else { return false }
            return element.frame.maxY <= name && !ours.contains(element.identifier)
        })
    }

    @MainActor
    private func launchLibrary() throws -> XCUIApplication {
        let bundle = Bundle(for: LibraryiPadTests.self)
        let page = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "webp"))
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try libraryScenario(),
            "COMIC_UI_TEST_PUBLICATION": try parrotInSixPages(),
            "COMIC_UI_TEST_ARTWORK": try Data(contentsOf: page).base64EncodedString()
        ])
        XCTAssertTrue(app.buttons["library.featured"].waitToExist(timeout: 30))
        return app
    }

    /// Waits until exactly `numbers` of the comic's six pages are on the screen. The next page may be ready beside it.
    @MainActor
    private func assertPages(_ numbers: [Int], in app: XCUIApplication,
                             file: StaticString = #filePath, line: UInt = #line) {
        var shown: [Int] = []
        let isRight = comesTrue(within: 30) {
            let screen = app.frame
            shown = (1...6).filter { number in
                let page = self.artwork(of: number, in: app)
                guard page.exists else { return false }
                return screen.contains(CGPoint(x: page.frame.midX, y: page.frame.midY))
            }
            return shown == numbers
        }
        XCTAssertTrue(isRight, "Pages \(numbers) should show, not \(shown).", file: file, line: line)
    }

    @MainActor
    private func artwork(of page: Int, in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: "Page \(page) artwork").first
    }
}
