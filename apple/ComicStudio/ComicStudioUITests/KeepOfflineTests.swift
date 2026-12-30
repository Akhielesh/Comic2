import XCTest

/// Keep offline from a comic's page to the Downloads page in the Account sheet, with no network: the size comes first,
/// nothing downloads before the person's yes, and Remove all asks before it removes. The catalog is
/// LibraryOriginalsScenario.json and the comic the Seventh Parrot fixture. Then the same question in the reader.
final class KeepOfflineTests: XCTestCase {
    private let slug = "DSOriginalBird001"
    /// Long for a busy CI Mac; a wait ends as soon as the alert shows.
    private static let firstAlertWait: TimeInterval = 30

    @MainActor
    func testKeepAComicOfflineAndRemoveItInDownloads() throws {
        continueAfterFailure = false
        let bundle = Bundle(for: KeepOfflineTests.self)
        let book = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "json"))
        let page = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "webp"))
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try libraryScenario(),
            "COMIC_UI_TEST_PUBLICATION": try String(contentsOf: book, encoding: .utf8),
            "COMIC_UI_TEST_ARTWORK": try Data(contentsOf: page).base64EncodedString()
        ])
        openComicsPage(in: app)

        let keep = app.buttons["comic.offline.keep"]
        bringIntoReach(keep, in: app)
        keep.tap()
        let question = app.alerts.first
        XCTAssertTrue(question.waitToExist(timeout: Self.firstAlertWait), "Keep offline asks first.")
        let size = question.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "69 KB to download.")).first
        XCTAssertTrue(size.exists, "The size comes before the download.")
        attachDesignScreenshot(app, named: "keep-offline-question")
        question.buttons["Keep offline"].tap()
        let isKept = app.buttons["comic.offline.kept"]
        XCTAssertTrue(isKept.waitToExist(timeout: 15), "The comic is kept.")
        attachDesignScreenshot(app, named: "kept-offline")
        XCTAssertTrue(waitUntil(isKept, isHittable: true))
        isKept.tap()
        let remove = app.comicMenuItem("comic.offline.remove", named: "Remove download")
        XCTAssertTrue(remove.waitToExist(timeout: 15), "The copy can be removed where it was kept.")
        // The margin beside the page: a tap there closes the menu and does nothing else.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.985, dy: 0.5)).tap()
        waitForDismissal(of: remove)
        XCTAssertTrue(waitUntil(isKept, isHittable: true), "Closing the menu keeps the copy.")

        // Back to the Library. The account is at the top of what scrolls, above the comic just opened.
        app.navigationBars.buttons.first.tap()
        let account = app.buttons.matching(identifier: "shell.account").first
        XCTAssertTrue(account.waitToExist(timeout: 15))
        for _ in 0..<4 where account.frame.minY < app.frame.minY + 60 { app.swipeDown(velocity: .slow) }
        XCTAssertTrue(waitUntil(account, isHittable: true))
        account.tap()
        let downloads = element("account.downloads", in: app)
        XCTAssertTrue(downloads.waitToExist(timeout: 15))
        downloads.tap()
        let kept = app.buttons["downloads.comic." + slug]
        XCTAssertTrue(kept.waitToExist(timeout: 15))
        attachDesignScreenshot(app, named: "downloads")
        try auditControls(["downloads.remove." + slug, "downloads.removeAll", "downloads.wifiOnly", "downloads.limit"],
                          of: app)
        kept.tap()
        // Close is there from the start; the page buttons come only with the comic's pages.
        XCTAssertTrue(app.buttons["reader.nextPage"].waitToExist(timeout: 15),
                      "A kept comic opens from Downloads.")
        let closeReader = app.buttons["sharedLink.close"]
        XCTAssertTrue(closeReader.waitToExist(timeout: 15))
        closeReader.tap()
        waitForDismissal(of: closeReader)

        let removeAll = app.buttons["downloads.removeAll"]
        bringIntoReach(removeAll, in: app)
        removeAll.tap()
        let yes = app.buttons.matching(NSPredicate(format: "label == %@ AND identifier != %@", "Remove all",
                                                   "downloads.removeAll")).first
        XCTAssertTrue(yes.waitToExist(timeout: 15), "Remove all asks first.")
        yes.tap()
        XCTAssertTrue(element("downloads.empty", in: app).waitToExist(timeout: 15))
    }

    /// On iPhone the transcript is a sheet with the reader's bars in reach behind it, and an alert asked for under a
    /// sheet never shows: Keep offline closes the transcript first.
    @MainActor
    func testTheReaderAsksWithItsTranscriptOpen() throws {
        continueAfterFailure = false
        let file = try XCTUnwrap(Bundle(for: KeepOfflineTests.self).url(forResource: "OriginalParrotPage",
                                                                        withExtension: "json"))
        var book = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
        var document = try XCTUnwrap(book["doc"] as? [String: Any])
        var urls = try XCTUnwrap(book["urls"] as? [String: String])
        // Reading keeps the page by itself but no recording, so there is something left to ask about.
        let path = "pub/K1234567890abcdefghijk/audio-0123456789ab.wav"
        document["castAudio"] = ["editions": ["en": ["page-2-line-1": ["path": path, "ms": 8000]]]]
        urls[path] = "https://bdjfmxfmhqhzvgrhbbzm.supabase.co/storage/v1/object/public/comic-assets/" + path
        book["doc"] = document
        book["urls"] = urls
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/\(slug)?p=2&lang=en",
                               publication: String(decoding: try JSONSerialization.data(withJSONObject: book),
                                                   as: UTF8.self))
        let transcript = app.buttons["Transcript"]
        XCTAssertTrue(transcript.waitToExist(timeout: 30))
        transcript.tap()
        XCTAssertTrue(app.buttons["reader.transcript.done"].waitToExist(timeout: 15))
        let more = app.buttons["reader.more"]
        XCTAssertTrue(waitUntil(more, isHittable: true), "The bars stay in reach at half height.")
        more.tap()
        let keep = app.comicMenuItem("comic.offline", named: "Keep offline")
        XCTAssertTrue(keep.waitToExist(timeout: 15))
        keep.tap()
        let question = app.alerts.first
        XCTAssertTrue(question.waitToExist(timeout: Self.firstAlertWait),
                      "The question has to show, not only be asked for.")
        question.buttons["Cancel"].tap()
        waitForDismissal(of: question)
        XCTAssertTrue(waitUntil(more, isHittable: true), "The reader is still there.")
    }

    @MainActor
    private func openComicsPage(in app: XCUIApplication) {
        let library = app.tab("Library")
        XCTAssertTrue(library.waitToExist(timeout: 15))
        library.tap()
        let cover = app.buttons.matching(identifier: "library.comic." + slug).first
        bringIntoReach(cover, in: app)
        cover.tap()
        XCTAssertTrue(app.buttons["comic.read"].waitToExist(timeout: 15))
    }

    @MainActor
    private func element(_ identifier: String, in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: identifier).first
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
        XCTAssertTrue(element.isHittable, "It never came into reach.", file: file, line: line)
    }
}
