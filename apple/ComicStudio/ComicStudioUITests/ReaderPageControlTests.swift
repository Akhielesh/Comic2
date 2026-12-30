import XCTest

/// The page control of a longer comic: a finger that drags along the reader's row scrubs through the book, and a tap on
/// it shows every page, chapter by chapter.
final class ReaderPageControlTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testDraggingAlongTheRowGoesThroughTheBook() throws {
        continueAfterFailure = false
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=4&lang=en",
                               publication: try ninePageFixture(), artwork: twoPanelArtwork())
        let page = app.buttons["Page 4"]
        XCTAssertTrue(page.waitToExist(timeout: 30))
        XCTAssertEqual(page.value as? String, "of 9")
        let art = app.descendants(matching: .any).matching(identifier: "Page 4 artwork").first
        XCTAssertTrue(art.waitToExist(timeout: Self.wait))
        attachDesignScreenshot(app, named: "reader-page-control")

        let next = app.buttons["reader.nextPage"]
        page.press(forDuration: 0.1, thenDragTo: next)
        XCTAssertTrue(app.buttons["Page 9"].waitToExist(timeout: Self.wait), "The row's end is the book's end.")
        XCTAssertTrue(next.isEnabled, "After the last page comes the End card.")
    }

    /// After a jump one tap leads back, and after the next ordinary turn nothing is left of it.
    @MainActor
    func testAJumpOffersTheWayBackUntilTheNextTurn() throws {
        continueAfterFailure = false
        let environment = [
            UITestLaunch.openURLKey: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=4&lang=en",
            "COMIC_UI_TEST_PUBLICATION": try ninePageFixture(),
            "COMIC_UI_TEST_ARTWORK": twoPanelArtwork().base64EncodedString()
        ]
        let app = launchApp(environment: environment)
        let page = app.buttons["Page 4"], back = app.buttons["reader.wayBack"]
        XCTAssertTrue(page.waitToExist(timeout: 30))
        XCTAssertFalse(back.exists)
        page.press(forDuration: 0.1, thenDragTo: app.buttons["reader.nextPage"])
        XCTAssertTrue(app.buttons["Page 9"].waitToExist(timeout: Self.wait))
        XCTAssertTrue(waitUntil(back, isHittable: true))
        XCTAssertEqual(back.label, "Back to page 4")
        XCTAssertLessThanOrEqual(back.frame.maxY, app.buttons["reader.previousPage"].frame.minY + 1)
        attachDesignScreenshot(app, named: "reader-way-back")
        try auditControls(["reader.wayBack"], of: app)
        back.tap()
        XCTAssertTrue(page.waitToExist(timeout: Self.wait), "It leads to the page the jump began on.")
        waitForDismissal(of: back)

        page.press(forDuration: 0.1, thenDragTo: app.buttons["reader.nextPage"])
        XCTAssertTrue(back.waitToExist(timeout: Self.wait))
        app.buttons["reader.previousPage"].tap()
        XCTAssertTrue(app.buttons["Page 8"].waitToExist(timeout: Self.wait))
        waitForDismissal(of: back)

        // At the largest text size, in the dark. The words open with the comic, under the page.
        let large = launchApp(environment: environment.inTheDark, arguments: UITestLaunch.largestTextArguments)
        let done = large.buttons["reader.transcript.done"], largeBack = large.buttons["reader.wayBack"]
        XCTAssertTrue(waitUntil(done, isHittable: true, timeout: 30))
        done.tap()
        waitForDismissal(of: done)
        large.buttons["Page 4"].press(forDuration: 0.1, thenDragTo: large.buttons["reader.nextPage"])
        XCTAssertTrue(waitUntil(largeBack, isHittable: true))
        XCTAssertLessThanOrEqual(largeBack.frame.maxY, large.buttons["reader.previousPage"].frame.minY + 1,
                                 "It stands over the page controls and covers none of them.")
        XCTAssertTrue(large.frame.contains(largeBack.frame), "All of it is on the screen.")
        attachDesignScreenshot(large, named: "reader-way-back-largest-dark")
    }

    /// Every page comes in a small copy as well. Here nothing else comes: the list of pages is full of pictures, and the
    /// page itself shows the small one instead of a problem.
    @MainActor
    func testTheListOfPagesNeedsOnlyTheSmallCopies() throws {
        continueAfterFailure = false
        let app = launchApp(environment: [
            UITestLaunch.openURLKey: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=4&lang=en",
            "COMIC_UI_TEST_PUBLICATION": try ninePageFixture(hasSmallCopies: true),
            "COMIC_UI_TEST_ARTWORK": magentaPicture().base64EncodedString(),
            "COMIC_UI_TEST_ARTWORK_ONLY": "small"
        ])
        let row = app.buttons["Page 4"]
        XCTAssertTrue(row.waitToExist(timeout: 30))
        let art = app.descendants(matching: .any).matching(identifier: "Page 4 artwork").first
        XCTAssertTrue(art.waitToExist(timeout: Self.wait))
        XCTAssertTrue(showsMagenta(art), "The small copy stands in for the page.")
        XCTAssertFalse(app.buttons["reader.page.retry"].exists, "A page that shows has not failed.")

        row.tap()
        // The page on screen has its picture already. This one is asked for by the list.
        let other = app.buttons["Page 7"]
        XCTAssertTrue(waitUntil(other, isHittable: true))
        XCTAssertTrue(showsMagenta(other), "A page in the list shows its small copy.")

        let chapter = app.staticTexts["The night train"]
        XCTAssertTrue(chapter.exists, "A chapter's name stands over its pages.")
        XCTAssertTrue(app.staticTexts["Before the rain"].exists)
        attachDesignScreenshot(app, named: "reader-pages-chapters")
        other.tap()
        waitForDismissal(of: chapter)
        XCTAssertTrue(app.descendants(matching: .any).matching(identifier: "Page 7 artwork").first
            .waitToExist(timeout: Self.wait), "A page under a heading opens as any other.")
    }

    /// The bilingual fixture as plain artwork that reads from the left, with nine pages and a chapter from page 3 and from
    /// page 6. With small copies, each of its pages has a picture of its own.
    private func ninePageFixture(hasSmallCopies: Bool = false) throws -> String {
        let data = Data(try bilingualStoryFixture().utf8)
        var fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        var document = try XCTUnwrap(fixture["doc"] as? [String: Any])
        document["pageDesign"] = nil
        document["format"] = ["language": "en", "readingDirection": "ltr", "lettering": "in_art"]
        var pages = try XCTUnwrap(document["pages"] as? [[String: Any]])
        let last = try XCTUnwrap(pages.last)
        for number in 3...9 {
            var page = last
            page["id"] = "pg_\(number)"
            page["n"] = number
            page["chapterTitle"] = [3: "Before the rain", 6: "The night train"][number]
            pages.append(page)
        }
        if hasSmallCopies {
            var urls = try XCTUnwrap(fixture["urls"] as? [String: String])
            let storage = "https://bdjfmxfmhqhzvgrhbbzm.supabase.co/storage/v1/object/public/comic-assets/"
            for index in pages.indices {
                let name = "pub/K1234567890abcdefghijk/page-00000000000\(index)"
                var render = pages[index]["render"] as? [String: Any] ?? [:]
                render["asset"] = ["path": name + ".webp", "w": 1_024, "h": 1_536,
                                   "variants": [["path": name + "-w480.webp", "w": 480, "h": 720]]] as [String: Any]
                pages[index]["render"] = render
                for path in [name + ".webp", name + "-w480.webp"] { urls[path] = storage + path }
            }
            fixture["urls"] = urls
        }
        document["pages"] = pages
        fixture["doc"] = document
        return String(decoding: try JSONSerialization.data(withJSONObject: fixture), as: UTF8.self)
    }
}
