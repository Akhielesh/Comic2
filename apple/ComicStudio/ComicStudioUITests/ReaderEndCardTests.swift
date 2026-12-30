import XCTest

/// After the last page: the End card of a Studio Original with who made it and the cast, the next issue of its series from
/// a scripted catalog, Read again, and the way to the Library; and after the last issue that is out, when the next arrives.
final class ReaderEndCardTests: XCTestCase {
    private static let wait: TimeInterval = 15

    /// The scripted catalog with a series in it. By the shelf alone the fox would come after the parrots.
    private func scenarioWithSeries() throws -> String {
        let series: [String: Any] = [
            "name": "Small Hours", "is_public": true, "is_forced_private": false, "content_rating": "PG",
            "studioVersion": 4, "shareSlug": "Sm4llHourSeries01", "setKind": "series",
            "setMembers": [["s": "DSOriginalFox0001", "n": 1], ["s": "DSOriginalBird001", "n": 2],
                           ["s": "DSOriginalNite001", "n": 3]] as [[String: Any]]
        ]
        let catalog = try JSONSerialization.jsonObject(with: Data(try libraryScenario().utf8)) as? [String: Any]
        let routes = try XCTUnwrap(catalog?["routes"] as? [[String: Any]]).map { route -> [String: Any] in
            guard route["path"] as? String == "/rest/v1/projects" else { return route }
            return route.merging(["steps": [["status": 200, "body": [series]] as [String: Any]]]) { $1 }
        }
        return String(decoding: try JSONSerialization.data(withJSONObject: ["routes": routes]), as: UTF8.self)
    }

    @MainActor
    func testTheEndLeadsToTheNextStoryAndBackToTheStart() throws {
        continueAfterFailure = false
        let image = try XCTUnwrap(Bundle(for: ReaderEndCardTests.self).url(forResource: "OriginalParrotPage",
                                                                           withExtension: "webp"))
        let book = try parrotBook { document in
            document["reader"] = ["credits": "Words and pictures by the Rao family"]
            document["cast"] = [("Kamali", "lead"), ("Ammu", "support"), ("Festival crowd", "extra"), ("Bo", "support")]
                .map { ["id": $0.0, "name": $0.0, "tier": $0.1] }
        }
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try scenarioWithSeries(),
            UITestLaunch.openURLKey: "https://comics.dreamstreamstudio.ai/c/DSOriginalBird001?p=2&lang=en",
            "COMIC_UI_TEST_PUBLICATION": book,
            "COMIC_UI_TEST_ARTWORK": try Data(contentsOf: image).base64EncodedString()
        ])
        let next = app.buttons["reader.nextPage"]
        XCTAssertTrue(next.waitToExist(timeout: 30))
        next.tap()

        let end = app.descendants(matching: .any).matching(identifier: "reader.end").first
        XCTAssertTrue(end.waitToExist(timeout: Self.wait))
        let story = app.buttons["reader.end.next"]
        XCTAssertTrue(story.waitToExist(timeout: Self.wait))
        XCTAssertEqual(story.label, "Next: Issue 3, The Night Garden Atlas", "The series goes on.")
        XCTAssertFalse(next.isEnabled, "Nothing comes after the End card.")

        let credits = app.staticTexts["reader.end.credits"], starring = app.staticTexts["reader.end.starring"]
        XCTAssertTrue(credits.exists)
        XCTAssertEqual(credits.label, "Words and pictures by the Rao family")
        XCTAssertTrue(starring.exists, "The cover gives way to the cast's names.")
        XCTAssertEqual(starring.label, "Starring Kamali, Ammu and Bo")
        // A button under the bottom bar counts as hittable too.
        let more = app.buttons["reader.end.more"], bar = app.buttons["reader.previousPage"]
        XCTAssertTrue(more.waitToExist(timeout: Self.wait))
        XCTAssertTrue(comesTrue(within: Self.wait) { more.frame.maxY <= bar.frame.minY },
                      "The whole card shows without scrolling.")
        attachDesignScreenshot(app, named: "end-card-credits")

        // Three levels: the next story, the same one again, and further on as rows across the card.
        let again = app.buttons["reader.end.readAgain"], library = app.buttons["reader.end.library"]
        XCTAssertTrue(again.waitToExist(timeout: Self.wait))
        let levels = [story, again, library, more].map(\.frame)
        for (upper, lower) in zip(levels, levels.dropFirst()) {
            XCTAssertLessThan(upper.maxY, lower.minY + 1, "\(levels)")
        }
        XCTAssertGreaterThan(levels[2].height, 43)
        XCTAssertEqual(levels[2].width, levels[0].width, accuracy: 1, "The whole row is the button.")
        again.tap()
        XCTAssertTrue(app.buttons["Page 2"].waitToExist(timeout: Self.wait), "The fixture's first page is page 2.")

        next.tap()
        XCTAssertTrue(story.waitToExist(timeout: Self.wait))
        XCTAssertTrue(waitUntil(story, isHittable: true))
        story.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2)).tap()
        // Only the parrots are scripted, so what opens says that it cannot be read here.
        waitForDismissal(of: end)
    }

    /// The series' third issue comes out in three days.
    @MainActor
    func testAfterTheLastIssueTheEndSaysWhenTheNextOneArrives() throws {
        continueAfterFailure = false
        let second = SeriesScript.second
        let environment = try SeriesScript.environment(opening: second, answers: [
            second: [SeriesScript.issue(second)], SeriesScript.series: [SeriesScript.seriesPage()]
        ])
        let app = launchApp(environment: environment)
        turnToTheEnd(of: app)
        let arrives = app.staticTexts["reader.end.arrives"]
        XCTAssertTrue(arrives.waitToExist(timeout: Self.wait))
        let day = SeriesScript.release.formatted(.dateTime.weekday(.wide).month(.wide).day())
        XCTAssertTrue(arrives.label.hasPrefix("Issue 3 arrives \(day) at "), "VoiceOver reads it whole: \(arrives.label)")
        XCTAssertFalse(app.buttons["reader.end.next"].exists, "No other comic stands in for the next issue.")
        let calendar = app.buttons["reader.end.calendar"], series = app.buttons["reader.end.series"]
        XCTAssertTrue(calendar.exists && series.exists)
        let more = app.buttons["reader.end.more"], bar = app.buttons["reader.previousPage"]
        XCTAssertTrue(comesTrue(within: Self.wait) { more.exists && more.frame.maxY <= bar.frame.minY },
                      "The whole card shows without scrolling.")
        try auditControls(["reader.end.arrives", "reader.end.calendar", "reader.end.series"], of: app)
        attachDesignScreenshot(app, named: "end-card-arrives")

        calendar.tap()
        let sheet = app.descendants(matching: .any).matching(identifier: "calendarSheet").first
        XCTAssertTrue(sheet.waitToExist(timeout: 30), "The system's sheet needs no permission.")
        cancelCalendar(sheet, in: app)
        XCTAssertTrue(waitUntil(series, isHittable: true), "Cancel comes back to the End card.")
        series.tap()
        let third = app.buttons["set.issue.3"]
        // The series' own page has the issue that is still to come.
        scroll(app, to: third)
        app.navigationBars["Moon Pirates"].buttons["sharedLink.close"].tap()
        waitForDismissal(of: third)
        XCTAssertTrue(waitUntil(calendar, isHittable: true), "Close comes back to the End card.")

        // The card at the largest text size, in the dark: it scrolls, and no word is cut.
        let large = launchApp(environment: environment.inTheDark, arguments: UITestLaunch.largestTextArguments)
        // At this size the words open with the comic, under the page, and would take the swipes.
        let done = large.buttons["reader.transcript.done"]
        XCTAssertTrue(waitUntil(done, isHittable: true, timeout: 30))
        done.tap()
        waitForDismissal(of: done)
        turnToTheEnd(of: large)
        let end = large.descendants(matching: .any).matching(identifier: "reader.end").first
        let close = large.buttons["sharedLink.close"]
        XCTAssertTrue(comesTrue(within: Self.wait) { end.exists && end.frame.minY > close.frame.maxY },
                      "The card shows its top first.")
        let words = large.staticTexts["reader.end.arrives"]
        comeDown(to: words, in: large)
        XCTAssertGreaterThan(words.frame.height, 60, "The words grow.")
        attachDesignScreenshot(large, named: "end-card-arrives-largest-dark")
        comeDown(to: large.buttons["reader.end.series"], in: large)
        XCTAssertLessThan(large.buttons["reader.end.calendar"].frame.maxY, large.buttons["reader.end.series"].frame.minY + 1,
                          "The two buttons stand one over the other.")
    }

    /// All of a comic can be read in its transcript. At the End card the words step aside by themselves, and on the way
    /// back they are there again.
    @MainActor
    func testTheTranscriptTurnsThePagesAndStepsAsideAtTheEnd() throws {
        continueAfterFailure = false
        let environment = [
            "COMIC_UI_TEST_SCENARIO": try libraryScenario(),
            UITestLaunch.openURLKey: "https://comics.dreamstreamstudio.ai/c/DSOriginalBird001?p=1&lang=en",
            "COMIC_UI_TEST_PUBLICATION": try parrotBook { document in
                guard let page = (document["pages"] as? [[String: Any]])?.first else { return }
                document["pages"] = (1...3).map { number in
                    page.merging(["id": "page-\(number)", "n": number, "panels": [["lines": [
                        ["id": "page-\(number)-line-1", "kind": "caption", "text": "The words of page \(number)."]
                    ]]]] as [String: Any]) { $1 }
                }
            },
            "COMIC_UI_TEST_ARTWORK": twoPanelArtwork().base64EncodedString()
        ]
        let app = launchApp(environment: environment)
        let transcript = app.buttons["Transcript"]
        XCTAssertTrue(transcript.waitToExist(timeout: 30))
        transcript.tap()
        let done = app.buttons["reader.transcript.done"], play = app.buttons["reader.transcript.play"]
        XCTAssertTrue(waitUntil(done, isHittable: true))
        XCTAssertTrue(play.waitToExist(timeout: Self.wait))
        XCTAssertEqual(play.label, "Play", "A reading can begin here.")
        XCTAssertFalse(app.buttons["reader.transcript.previous"].isEnabled, "Nothing comes before the first page.")
        attachDesignScreenshot(app, named: "transcript-head")
        // The audit goes through the text sizes. At the largest the words stand under the page, and then in a sheet again.
        try auditControls(["reader.transcript.next", "reader.transcript.play", "reader.transcript.done"], of: app)
        XCTAssertTrue(waitUntil(done, isHittable: true), "Another text size does not close the transcript.")
        readToTheEnd(of: app)
        XCTAssertTrue(waitUntil(app.buttons["reader.end.readAgain"], isHittable: true), "The card is free to use.")
        app.buttons["reader.previousPage"].tap()
        XCTAssertTrue(waitUntil(done, isHittable: true), "Nobody has closed it.")
        XCTAssertTrue(transcriptLine("The words of page 3.", in: app).waitToExist(timeout: Self.wait))

        // At the largest text size, in the dark: the words open with the comic, under the page.
        let large = launchApp(environment: environment.inTheDark, arguments: UITestLaunch.largestTextArguments)
        let next = large.buttons["reader.transcript.next"], largeDone = large.buttons["reader.transcript.done"]
        XCTAssertTrue(waitUntil(next, isHittable: true, timeout: 30))
        XCTAssertGreaterThan(next.frame.height, 47)
        XCTAssertGreaterThan(largeDone.frame.maxX, next.frame.maxX)
        XCTAssertLessThanOrEqual(largeDone.frame.maxX, large.frame.maxX, "The row fits the screen.")
        attachDesignScreenshot(large, named: "transcript-head-largest-dark")
        readToTheEnd(of: large)
        attachDesignScreenshot(large, named: "transcript-aside-largest-dark")
        large.buttons["reader.previousPage"].tap()
        XCTAssertTrue(waitUntil(largeDone, isHittable: true))
    }

    /// From page 1 through the three pages with the transcript's own button, and on to the End card.
    @MainActor
    private func readToTheEnd(of app: XCUIApplication) {
        let next = app.buttons["reader.transcript.next"], done = app.buttons["reader.transcript.done"]
        for page in 1...3 {
            XCTAssertTrue(transcriptLine("The words of page \(page).", in: app).waitToExist(timeout: Self.wait))
            XCTAssertTrue(waitUntil(next, isHittable: true))
            next.tap()
        }
        XCTAssertTrue(app.descendants(matching: .any).matching(identifier: "reader.end").first
            .waitToExist(timeout: Self.wait))
        waitForDismissal(of: done)
    }

    /// Past the three pages of the series' issue.
    @MainActor
    private func turnToTheEnd(of app: XCUIApplication) {
        let next = app.buttons["reader.nextPage"]
        XCTAssertTrue(next.waitToExist(timeout: 30))
        for page in 1...3 {
            XCTAssertTrue(app.buttons["Page \(page)"].waitToExist(timeout: Self.wait))
            XCTAssertTrue(waitUntil(next, isHittable: true))
            next.tap()
        }
    }

    /// The voice comes to the end by itself, and there, not on a card the person turned to, it offers to read on.
    @MainActor
    func testAComicReadToItsEndOffersToReadTheNextOne() throws {
        continueAfterFailure = false
        let image = try XCTUnwrap(Bundle(for: ReaderEndCardTests.self).url(forResource: "OriginalParrotPage",
                                                                           withExtension: "webp"))
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try libraryScenario(),
            UITestLaunch.openURLKey: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=2&lang=hi",
            "COMIC_UI_TEST_PUBLICATION": try fullyRecordedFixture(),
            "COMIC_UI_TEST_ARTWORK": try Data(contentsOf: image).base64EncodedString(),
            "COMIC_UI_TEST_AUDIO": try secondOfSilence().base64EncodedString()
        ])
        let readToMe = app.buttons["reader.readToMe"]
        XCTAssertTrue(readToMe.waitToExist(timeout: 30))
        readToMe.tap()

        let readOn = app.buttons["reader.end.readNext"]
        XCTAssertTrue(readOn.waitToExist(timeout: 60), "The last line leads to the End card.")
        XCTAssertTrue(app.buttons["reader.end.next"].exists)
        attachDesignScreenshot(app, named: "end-card-read-on")

        app.buttons["reader.previousPage"].tap()
        XCTAssertTrue(app.buttons["Page 2"].waitToExist(timeout: Self.wait))
        app.buttons["reader.nextPage"].tap()
        XCTAssertTrue(app.buttons["reader.end.next"].waitToExist(timeout: Self.wait))
        XCTAssertTrue(comesTrue(within: Self.wait) { !readOn.exists })
    }

    /// The first second of the silent recording, with its new length in the header.
    private func secondOfSilence() throws -> Data {
        let second = 8_000
        var wav = try silentRecording().prefix(44 + second)
        for (place, length) in [(4, 36 + second), (40, second)] {
            withUnsafeBytes(of: UInt32(length).littleEndian) { wav.replaceSubrange(place..<place + 4, with: $0) }
        }
        return wav
    }

    /// Opened from Search, the comic is not over the Library, and that is where the button says it goes.
    @MainActor
    func testMoreFromTheLibraryGoesToTheLibrary() throws {
        continueAfterFailure = false
        let bundle = Bundle(for: ReaderEndCardTests.self)
        let metadata = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "json"))
        let image = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "webp"))
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try libraryScenario(),
            "COMIC_UI_TEST_PUBLICATION": try String(contentsOf: metadata, encoding: .utf8),
            "COMIC_UI_TEST_ARTWORK": try Data(contentsOf: image).base64EncodedString()
        ])
        let search = app.tab("Search")
        XCTAssertTrue(search.waitToExist(timeout: Self.wait))
        show(search)
        let field = app.searchFields.first
        XCTAssertTrue(field.waitToExist(timeout: Self.wait))
        field.tapToType()
        field.typeText("parrot\n")
        let result = app.buttons.matching(identifier: "library.comic.DSOriginalBird001").first
        XCTAssertTrue(result.waitToExist(timeout: Self.wait))
        XCTAssertTrue(waitUntil(result, isHittable: true))
        result.tap()
        let read = app.buttons["comic.read"]
        XCTAssertTrue(read.waitToExist(timeout: Self.wait))
        XCTAssertTrue(waitUntil(read, isHittable: true))
        read.tap()

        let next = app.buttons["reader.nextPage"]
        XCTAssertTrue(next.waitToExist(timeout: Self.wait))
        next.tap()
        let more = app.buttons["reader.end.library"]
        XCTAssertTrue(more.waitToExist(timeout: Self.wait))
        if !more.isHittable { app.swipeUp(velocity: .slow) }
        more.tap()
        waitForDismissal(of: next)
        let library = app.tab("Library")
        XCTAssertTrue(library.waitToExist(timeout: Self.wait))
        XCTAssertTrue(waitUntil(library, isHittable: true))
        XCTAssertTrue(isShown(library), "It goes to the Library, not back to Search.")
    }
}
