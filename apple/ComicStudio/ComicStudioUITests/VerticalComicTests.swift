import XCTest

/// A vertical comic on an iPhone: its pages are one column with the End card after them. The finger scrolls it, and
/// whatever asks for a page brings that page's top to the top of the screen.
final class VerticalComicTests: XCTestCase {
    private static let wait: TimeInterval = 15
    private let link = "https://comics.dreamstreamstudio.ai/c/DSOriginalBird001"

    @MainActor
    func testTheColumnIsReadToItsEndByScrolling() throws {
        continueAfterFailure = false
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try libraryScenario(),
            "COMIC_UI_TEST_PUBLICATION": try verticalBook(),
            "COMIC_UI_TEST_ARTWORK": longPicture().base64EncodedString(),
            "COMIC_UI_TEST_READS": "DSOriginalBird001"
        ])
        let library = app.tab("Library")
        XCTAssertTrue(library.waitToExist(timeout: Self.wait))
        library.tap()
        let cover = app.buttons.matching(identifier: "library.comic.DSOriginalBird001").first
        bringCoverIntoReach(cover, in: app)
        cover.tap()
        let read = app.buttons["comic.read"]
        XCTAssertTrue(waitUntil(read, isHittable: true))
        XCTAssertEqual(read.label, "Read")
        read.tap()

        let next = app.buttons["reader.nextPage"]
        XCTAssertTrue(next.waitToExist(timeout: 30))
        XCTAssertTrue(comesTrue(within: Self.wait) { self.beginsAtTheTop(1, in: app) })
        XCTAssertTrue(push(app) { self.isBeingRead(2, in: app) }, "The second page follows the first.")
        waitForDismissal(of: next)
        attachDesignScreenshot(app, named: "vertical-comic")
        showReaderBars(on: "Page 2", in: app)
        XCTAssertTrue(push(app) { self.isBeingRead(3, in: app) })
        showReaderBars(on: "Page 3", in: app)

        // The End card counts once it fills more than half of the screen, and brings the bars with it.
        let isAtTheEnd = { next.exists && !next.isEnabled }
        XCTAssertTrue(push(app, atMost: 16, until: isAtTheEnd), "The End card comes after the last page.")
        let end = app.descendants(matching: .any).matching(identifier: "reader.end").first
        XCTAssertTrue(end.waitToExist(timeout: Self.wait))
        attachDesignScreenshot(app, named: "vertical-comic-end")
        XCTAssertTrue(push(app, down: true) { !isAtTheEnd() })
        showReaderBars(on: "Page 6", in: app)
        XCTAssertTrue(push(app, until: isAtTheEnd))

        app.buttons["sharedLink.close"].tap()
        XCTAssertTrue(waitUntil(read, isHittable: true))
        XCTAssertTrue(comesTrue(within: Self.wait) { read.label == "Read again" }, "It is \(read.label).")
        read.tap()
        XCTAssertTrue(next.waitToExist(timeout: 30))
        XCTAssertTrue(comesTrue(within: Self.wait) { self.beginsAtTheTop(1, in: app) }, "A finished comic begins anew.")
    }

    @MainActor
    func testEverythingThatAsksForAPageBringsItsTop() throws {
        continueAfterFailure = false
        let app = launchReader(link: link + "?p=4&lang=en", publication: try verticalBook(), artwork: longPicture())
        let fourth = app.buttons["Page 4"], next = app.buttons["reader.nextPage"]
        XCTAssertTrue(fourth.waitToExist(timeout: 30))
        XCTAssertTrue(comesTrue(within: Self.wait) { self.beginsAtTheTop(4, in: app) }, "The link names page 4.")

        fourth.press(forDuration: 0.1, thenDragTo: app.buttons["reader.previousPage"])
        XCTAssertTrue(app.buttons["Page 1"].waitToExist(timeout: Self.wait), "The row's start is the book's start.")
        XCTAssertTrue(comesTrue(within: Self.wait) { self.beginsAtTheTop(1, in: app) })
        attachDesignScreenshot(app, named: "vertical-comic-bars")

        // A tap at either side goes on by most of a screen.
        let first = columnPage(1, in: app), top = first.frame.minY
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.93, dy: 0.5)).tap()
        XCTAssertTrue(comesTrue(within: Self.wait) { first.frame.minY < top - app.frame.height * 0.5 })
        waitForDismissal(of: next)
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.07, dy: 0.5)).tap()
        XCTAssertTrue(comesTrue(within: Self.wait) { self.isBeingRead(2, in: app) }, "The left side goes on as well.")

        // One in the middle shows the bars, and the next one hides them.
        showReaderBars(on: "Page 2", in: app)
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.4)).tap()
        waitForDismissal(of: next)
        let second = columnPage(2, in: app)
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.4)).doubleTap()
        XCTAssertTrue(comesTrue(within: Self.wait) { second.frame.width > app.frame.width * 1.5 }, "It comes closer.")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.4)).doubleTap()
        XCTAssertTrue(comesTrue(within: Self.wait) { abs(second.frame.width - app.frame.width) < 2 })
        showReaderBars(on: "Page 2", in: app)

        app.launchEnvironment[UITestLaunch.openURLKey] = link
        startApp(app)
        XCTAssertTrue(app.buttons["Page 2"].waitToExist(timeout: 30), "The comic opens where it was left.")
        XCTAssertTrue(comesTrue(within: Self.wait) { self.beginsAtTheTop(2, in: app) })
        next.tap()
        XCTAssertTrue(comesTrue(within: Self.wait) { self.beginsAtTheTop(3, in: app) })
    }

    /// Somebody who listens can nudge the column and keep the line. Once its page has left the screen, the reading goes
    /// along.
    @MainActor
    func testReadToMeKeepsItsLineWhileItsPageIsInSight() throws {
        continueAfterFailure = false
        let app = launchReader(link: link + "?p=1&lang=en", publication: try spokenVerticalBook(), artwork: longPicture(),
                               audio: try silentRecording())
        let readToMe = app.buttons["reader.readToMe"]
        XCTAssertTrue(readToMe.waitToExist(timeout: 30))
        XCTAssertTrue(comesTrue(within: Self.wait) { self.beginsAtTheTop(1, in: app) })
        readToMe.tap()
        pauseReading(in: app, timeout: Self.wait)
        let line = app.staticTexts["readToMe.line"]
        XCTAssertTrue(line.waitToExist(timeout: Self.wait))
        let first = line.label
        XCTAssertTrue(first.hasSuffix("of page 1."), "It begins where the person looks: \(first)")

        XCTAssertTrue(push(app, by: 0.25) { self.isBeingRead(2, in: app) })
        XCTAssertGreaterThan(columnPage(1, in: app).frame.maxY, 0, "The end of the first page still shows.")
        XCTAssertFalse(comesTrue(within: 3) { line.label != first }, "The voice keeps its line: \(line.label)")
        // The bars say the page that is under the eyes, also while the voice is on the one before.
        showReaderBars(on: "Page 2", in: app)
        XCTAssertEqual(line.label, first)
        attachDesignScreenshot(app, named: "vertical-comic-read-to-me")

        let page = columnPage(1, in: app)
        XCTAssertTrue(push(app, by: 0.25) { !page.exists || page.frame.maxY < 0 })
        XCTAssertTrue(comesTrue(within: Self.wait) { line.label.hasSuffix("of page 2.") }, "It goes along: \(line.label)")
        XCTAssertEqual(app.buttons["readToMe.playPause"].label, "Play", "Scrolling does not start the voice.")
    }

    /// At the largest text size and in the dark: a page whose picture does not come says so in its own place, the others
    /// scroll past it, and it can be tried again.
    @MainActor
    func testAPageThatFailsLeavesTheOthersInPeace() throws {
        continueAfterFailure = false
        let app = launchApp(environment: [
            UITestLaunch.openURLKey: link + "?p=3&lang=en",
            "COMIC_UI_TEST_PUBLICATION": try verticalBook(),
            "COMIC_UI_TEST_ARTWORK": longPicture().base64EncodedString(),
            // More often than the reader asks by itself.
            "COMIC_UI_TEST_ARTWORK_FAILS": "page-000000000003:14"
        ].inTheDark, arguments: UITestLaunch.largestTextArguments)
        let retry = app.buttons["reader.page.retry"], next = app.buttons["reader.nextPage"]
        XCTAssertTrue(retry.waitToExist(timeout: 30), "The page says that it could not load.")
        // At this size the words open with the comic, under the page. Without them the column has the whole screen.
        let done = app.buttons["reader.transcript.done"]
        XCTAssertTrue(waitUntil(done, isHittable: true))
        done.tap()
        waitForDismissal(of: done)
        let isInReach = { retry.exists && (0.1...0.65).contains(retry.frame.midY / app.frame.height) }
        XCTAssertTrue(push(app, until: isInReach), "All of the note can be scrolled into sight.")
        attachDesignScreenshot(app, named: "vertical-comic-note-largest-text-dark")
        try auditColumn(of: app)

        XCTAssertTrue(push(app) { self.isBeingRead(4, in: app) }, "The next page is there.")
        showReaderBars(on: "Page 4", in: app)
        app.buttons["reader.previousPage"].tap()
        XCTAssertTrue(app.buttons["Page 3"].waitToExist(timeout: Self.wait))
        XCTAssertTrue(retry.waitToExist(timeout: Self.wait))
        XCTAssertTrue(push(app, until: isInReach))
        let third = columnPage(3, in: app)
        for _ in 0..<10 {
            _ = comesTrue(within: Self.wait) { third.exists || retry.exists }
            if third.exists { break }
            retry.tap()
        }
        XCTAssertTrue(third.waitToExist(timeout: Self.wait), "Try again brings the picture.")
        waitForDismissal(of: retry)

        XCTAssertTrue(push(app, atMost: 16) { next.exists && !next.isEnabled })
        let end = app.descendants(matching: .any).matching(identifier: "reader.end").first
        XCTAssertTrue(end.waitToExist(timeout: Self.wait))
        attachDesignScreenshot(app, named: "vertical-comic-end-largest-text-dark")
        XCTAssertGreaterThanOrEqual(end.frame.minY, columnPage(6, in: app).frame.maxY, "The card begins under the last page.")
        try auditColumn(of: app)
    }

    /// The text has its largest size already, which leaves the audit's own check of that nothing to try. What runs off
    /// the screen or under the bars scrolls into the clear, and a button that has nothing to do is dimmed.
    @MainActor
    private func auditColumn(of app: XCUIApplication) throws {
        let close = app.buttons["sharedLink.close"], bar = app.buttons["reader.previousPage"]
        let top = close.exists ? close.frame.maxY : 0
        let bottom = bar.exists ? bar.frame.minY : app.frame.maxY
        let clear = CGRect(x: 0, y: top, width: app.frame.width, height: max(0, bottom - top))
        try auditAccessibility(of: app) { issue in
            if issue.auditType == .dynamicType { return true }
            guard let element = issue.element else { return false }
            return !element.isEnabled || !clear.contains(element.frame)
        }
    }
}
