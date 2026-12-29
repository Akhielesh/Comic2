import XCTest

/// From the Library's shelves into a comic, with no network: a cover opens the comic's page, Read opens the reader
/// over it, Look inside opens it at a page without keeping the place, and Continue reading goes straight to the saved
/// page. The catalog is LibraryOriginalsScenario.json, the comic itself the Seventh Parrot fixture in six pages, and
/// the saved pages COMIC_UI_TEST_READING ({"<slug>": page}), or what the reader itself keeps of the comics
/// COMIC_UI_TEST_READS names; both are Debug simulator seams.
final class LibraryBrowseTests: XCTestCase {
    private let parrot = "library.comic.DSOriginalBird001"

    /// Read to its last page and closed there, without the End card, the comic is a read one: on its page, on its cover
    /// and when it opens again.
    @MainActor
    func testACoverOpensTheComicsPageAndReadOpensTheReader() throws {
        continueAfterFailure = false
        let app = try launchLibrary(environment: ["COMIC_UI_TEST_READS": "DSOriginalBird001"])
        let cover = app.buttons.matching(identifier: parrot).first
        bringIntoReach(cover, in: app)
        XCTAssertFalse(cover.label.contains("Already read"))
        cover.tap()

        let read = app.buttons["comic.read"]
        XCTAssertTrue(read.waitToExist(timeout: 15), "A cover opens the comic's page.")
        XCTAssertEqual(read.label, "Read")
        XCTAssertTrue(app.staticTexts["comic.title"].exists)
        XCTAssertTrue(app.buttons["comic.share"].waitToExist(timeout: 15), "Share is in the bar.")
        attachDesignScreenshot(app, named: "comic-page")
        read.tap()
        // The comic's page has the same title, so the reader's own controls show that the comic opened; they come only
        // with its pages.
        let next = app.buttons["reader.nextPage"]
        XCTAssertTrue(next.waitToExist(timeout: 15), "Read opens the comic in the reader.")
        assertPage(1, in: app)
        for number in 2...6 {
            next.tap()
            assertPage(number, in: app)
        }
        let close = app.buttons["sharedLink.close"]
        XCTAssertTrue(close.waitToExist(timeout: 15))
        close.tap()
        XCTAssertTrue(waitUntil(read, isHittable: true), "Closing the reader comes back to the comic's page.")
        XCTAssertTrue(comesTrue(within: 15) { read.label == "Read again" }, "It is \(read.label).")
        XCTAssertTrue(app.staticTexts["comic.isRead"].exists, "The page says so where the progress bar was.")
        attachDesignScreenshot(app, named: "comic-page-read")

        read.tap()
        XCTAssertTrue(next.waitToExist(timeout: 30))
        assertPage(1, in: app)
        close.tap()
        waitForDismissal(of: close)
        app.navigationBars.buttons.first.tap()
        XCTAssertTrue(waitUntil(cover, isHittable: true))
        XCTAssertTrue(cover.label.contains("Already read"), "The cover has its mark: \(cover.label)")
    }

    /// A look at page 2 is not reading up to it: Read opens the comic where the person really was. It is the bar's Read
    /// here, which comes when the page's own has scrolled away.
    @MainActor
    func testLookInsideOpensAPageAndTheBarsReadThePlace() throws {
        continueAfterFailure = false
        let app = try launchLibrary()
        let cover = app.buttons.matching(identifier: parrot).first
        bringIntoReach(cover, in: app)
        cover.tap()
        let read = app.buttons["comic.read"]
        XCTAssertTrue(waitUntil(read, isHittable: true))
        read.tap()
        let next = app.buttons["reader.nextPage"]
        XCTAssertTrue(next.waitToExist(timeout: 30))
        // An earlier run on this simulator may have left the comic further on.
        let previous = app.buttons["reader.previousPage"]
        for _ in 0..<6 where previous.isEnabled { previous.tap() }
        assertPage(1, in: app)
        let close = app.buttons["sharedLink.close"]
        close.tap()
        waitForDismissal(of: close)

        let second = app.buttons["comic.lookInside.2"]
        bringIntoReach(second, in: app)
        attachDesignScreenshot(app, named: "look-inside")
        XCTAssertEqual(second.label, "Page 2")
        second.tap()
        XCTAssertTrue(next.waitToExist(timeout: 30), "A page of Look inside opens the reader.")
        assertPage(2, in: app)
        close.tap()
        waitForDismissal(of: close)

        let barRead = app.buttons["comic.barRead"]
        for _ in 0..<8 where !barRead.exists { app.swipeUp(velocity: .slow) }
        XCTAssertTrue(waitUntil(barRead, isHittable: true), "The bar has Read once the page's own is out of sight.")
        XCTAssertFalse(app.buttons["comic.share"].exists, "Share waits in the menu, so the title keeps its room.")
        attachDesignScreenshot(app, named: "comic-page-bar")
        barRead.tap()
        XCTAssertTrue(next.waitToExist(timeout: 30))
        assertPage(1, in: app)
    }

    @MainActor
    func testContinueReadingShowsTheSavedPageAndOpensTheReader() throws {
        continueAfterFailure = false
        let app = try launchLibrary(environment: ["COMIC_UI_TEST_READING": #"{"DSOriginalBird001": 2}"#])
        let heading = app.staticTexts["Continue reading"]
        XCTAssertTrue(heading.waitToExist(timeout: 15))
        XCTAssertLessThan(heading.frame.minY, app.buttons["library.featured"].frame.minY,
                          "The comic someone is in the middle of comes before the featured one.")
        XCTAssertTrue(app.staticTexts["Page 2 of 20"].exists)
        // Continue reading is above the Originals, so its card is the first of the two.
        let covers = app.buttons.matching(identifier: parrot)
        let cover = covers.first
        bringIntoReach(cover, in: app)
        cover.press(forDuration: 1.2)
        let remove = app.comicMenuItem("comic.removeFromContinueReading", named: "Remove from Continue reading")
        XCTAssertTrue(remove.waitToExist(timeout: 15))
        attachDesignScreenshot(app, named: "continue-reading-menu")
        remove.tap()
        let undo = app.buttons["removed.undo"]
        XCTAssertTrue(undo.waitToExist(timeout: 15), "Undo is offered where the comic was.")
        waitForDismissal(of: heading)
        undo.tap()
        XCTAssertTrue(heading.waitToExist(timeout: 15), "Undo brings the comic back, and its shelf with it.")
        XCTAssertTrue(app.staticTexts["Page 2 of 20"].exists, "It is at its page.")
        waitForDismissal(of: undo)

        bringIntoReach(cover, in: app)
        cover.tap()
        assertReaderTitle("The Weaver and the Seventh Parrot", in: app, timeout: 15)
        // The comic's own page has the same title; the reader's controls show that the comic itself opened.
        XCTAssertTrue(app.buttons["reader.nextPage"].waitToExist(timeout: 15))
    }

    /// A cover comes in its small file, or in its large one when there is no small one, and a shelf far down the page has
    /// its covers when a person gets there.
    @MainActor
    func testCoversComeWithoutASmallFileAndOnTheLastShelf() throws {
        continueAfterFailure = false
        let app = try launchLibrary(environment: ["COMIC_UI_TEST_SCENARIO": try scenarioWithMembers()])
        let first = app.buttons.matching(identifier: "library.comic." + member(1)).first
        bringIntoReach(first, in: app)
        XCTAssertTrue(showsMagenta(first), "The first comic's small cover is missing; its large one is not.")

        // The first comic of the last shelf. It is in the grid of community comics too, which comes after the shelves.
        let last = app.buttons.matching(identifier: "library.comic." + member(11)).first
        for _ in 0..<15 {
            if last.exists && last.frame.midY <= app.frame.maxY - 160 { break }
            app.swipeUp(velocity: .slow)
        }
        XCTAssertTrue(waitUntil(last, isHittable: true), "The last shelf should come into reach.")
        XCTAssertTrue(showsMagenta(last), "The last shelf shows its covers.")
    }

    private func member(_ number: Int) -> String { String(format: "LibraryCover%05d", number) }

    /// The scripted catalog with thirteen community comics in four styles, so the shelf of the last style is several
    /// screens down. Each cover is named by its large file. The first one has no small file.
    private func scenarioWithMembers() throws -> String {
        let host = "bdjfmxfmhqhzvgrhbbzm.supabase.co"
        let cover = { (number: Int) in "pub/K1234567890abcdefghijk/cover-0000000000" + String(format: "%02d", number) }
        let styles = ["Woodcut"] + ["Woodcut", "Ink", "Watercolour", "Pencil"].flatMap { Array(repeating: $0, count: 3) }
        let rows = (1...13).map { number -> [String: Any] in
            ["name": "Harbour Tale \(number)", "is_public": true, "is_forced_private": false,
             "content_rating": number > 9 ? "PG-13" : "PG", "studioVersion": 4, "shareSlug": member(number),
             "publicCover": cover(number) + "-w1080.webp", "shownStyle": styles[number - 1]]
        }
        let catalog = try JSONSerialization.jsonObject(with: Data(try libraryScenario().utf8)) as? [String: Any]
        var routes = try XCTUnwrap(catalog?["routes"] as? [[String: Any]]).map { route -> [String: Any] in
            guard route["path"] as? String == "/rest/v1/projects" else { return route }
            return route.merging(["steps": [["status": 200, "body": rows] as [String: Any]]]) { $1 }
        }
        let storage = "/storage/v1/object/public/comic-assets/"
        let picture = magentaPicture().base64EncodedString()
        for number in 1...13 {
            routes.append(["host": host, "path": storage + cover(number) + "-w1080.webp",
                           "steps": [["status": 200, "base64": picture] as [String: Any]]])
        }
        routes.append(["host": host, "path": storage + cover(1) + "-w480.webp", "steps": [["status": 404]]])
        return String(decoding: try JSONSerialization.data(withJSONObject: ["routes": routes]), as: UTF8.self)
    }

    @MainActor
    private func launchLibrary(environment: [String: String] = [:]) throws -> XCUIApplication {
        let bundle = Bundle(for: LibraryBrowseTests.self)
        let page = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "webp"))
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try libraryScenario(),
            "COMIC_UI_TEST_PUBLICATION": try parrotInSixPages(),
            "COMIC_UI_TEST_ARTWORK": try Data(contentsOf: page).base64EncodedString()
        ].merging(environment) { _, new in new })
        let library = app.tab("Library")
        XCTAssertTrue(library.waitToExist(timeout: 15))
        library.tap()
        XCTAssertTrue(app.buttons["library.featured"].waitToExist(timeout: 15))
        return app
    }

    /// Waits until page `number` is the one on the screen. The next page may be ready beside it.
    @MainActor
    private func assertPage(_ number: Int, in app: XCUIApplication, file: StaticString = #filePath,
                            line: UInt = #line) {
        let page = app.descendants(matching: .any).matching(identifier: "Page \(number) artwork").first
        let isShown = comesTrue(within: 30) {
            page.exists && app.frame.contains(CGPoint(x: page.frame.midX, y: page.frame.midY))
        }
        XCTAssertTrue(isShown, "Page \(number) should show.", file: file, line: line)
    }

    /// Scrolls until the middle of `element` is clear of the tab bar. Slow swipes carry no momentum.
    @MainActor
    private func bringIntoReach(_ element: XCUIElement, in app: XCUIApplication,
                                file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitToExist(timeout: 15), file: file, line: line)
        for _ in 0..<8 {
            if element.frame.midY < app.frame.maxY - 160 && element.isHittable { return }
            app.swipeUp(velocity: .slow)
        }
        XCTAssertTrue(element.isHittable, "The cover never came into reach.", file: file, line: line)
    }
}
