import XCTest

/// After the last page of a Studio Original: the End card with the next issue of its series from a scripted catalog,
/// Read again, and the way to the Library.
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
        let bundle = Bundle(for: ReaderEndCardTests.self)
        let metadata = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "json"))
        let image = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "webp"))
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try scenarioWithSeries(),
            UITestLaunch.openURLKey: "https://comics.dreamstreamstudio.ai/c/DSOriginalBird001?p=2&lang=en",
            "COMIC_UI_TEST_PUBLICATION": try String(contentsOf: metadata, encoding: .utf8),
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
