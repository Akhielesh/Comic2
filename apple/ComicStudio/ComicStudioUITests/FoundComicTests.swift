import XCTest

/// A comic the system found (EXPERIENCE § 2.9), chosen at launch with COMIC_UI_TEST_FOUND_COMIC as Spotlight, Siri or
/// Shortcuts would name it: a published one opens in the reader, one of the person's own in the Studio, over My comics.
/// What is in Spotlight and when it leaves is `Tests/ComicKitTests/SpotlightKeeperTests.swift`. No network.
final class FoundComicTests: XCTestCase {
    private static let key = "COMIC_UI_TEST_FOUND_COMIC"

    @MainActor
    func testAPublishedComicOpensInTheReader() throws {
        continueAfterFailure = false
        let bundle = Bundle(for: FoundComicTests.self)
        let book = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "json"))
        let page = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "webp"))
        let app = launchApp(environment: [
            Self.key: "published.DSOriginalBird001",
            "COMIC_UI_TEST_SCENARIO": try libraryScenario(),
            "COMIC_UI_TEST_PUBLICATION": try String(contentsOf: book, encoding: .utf8),
            "COMIC_UI_TEST_ARTWORK": try Data(contentsOf: page).base64EncodedString()
        ])
        assertReaderTitle("The Weaver and the Seventh Parrot", in: app, timeout: 30)
    }

    @MainActor
    func testAnOwnComicOpensInTheStudioOverMyComics() throws {
        continueAfterFailure = false
        let app = launchApp(environment: [
            Self.key: "own." + AccountScenario.marketID,
            "COMIC_UI_TEST_SCENARIO": try AccountScenario.json(AccountScenario.comics),
            AccountScenario.accountKey: "signedIn",
            "COMIC_UI_TEST_ON_DEVICE": "[]"
        ])
        let close = app.buttons["workspace.close"]
        XCTAssertTrue(close.waitToExist(timeout: 30), "Their own comic opens in the Studio.")
        close.tap()
        waitForDismissal(of: close)
        XCTAssertTrue(waitUntil(app.myComic(AccountScenario.marketID), isHittable: true),
                      "Closing it comes back to My comics.")
    }
}
