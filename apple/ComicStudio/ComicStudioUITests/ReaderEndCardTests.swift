import XCTest

/// After the last page of a Studio Original: the End card with who made it and the cast, the next issue of its series from
/// a scripted catalog, Read again, and the way to the Library.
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

        let again = app.buttons["reader.end.readAgain"]
        XCTAssertTrue(again.waitToExist(timeout: Self.wait))
        again.tap()
        XCTAssertTrue(app.buttons["Page 2"].waitToExist(timeout: Self.wait), "The fixture's first page is page 2.")

        next.tap()
        XCTAssertTrue(story.waitToExist(timeout: Self.wait))
        XCTAssertTrue(waitUntil(story, isHittable: true))
        story.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2)).tap()
        // Only the parrots are scripted, so what opens says that it cannot be read here.
        waitForDismissal(of: end)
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
        search.tap()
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
