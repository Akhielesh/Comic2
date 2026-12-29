import UIKit
import XCTest

/// The ways in from outside the app (EXPERIENCE § 2.9), chosen at launch with COMIC_UI_TEST_WAY_IN as the Home Screen or
/// an App Shortcut would: Continue reading opens the comic this device keeps a place in, Search shows its field, New comic
/// signs in first and then opens the Studio, and Read to me reads the comic that is open. No network, no paid step.
final class WaysInTests: XCTestCase {
    private static let wait: TimeInterval = 20
    private static let key = "COMIC_UI_TEST_WAY_IN"

    @MainActor
    func testContinueReadingOpensTheComicReadLast() throws {
        continueAfterFailure = false
        let bundle = Bundle(for: WaysInTests.self)
        let book = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "json"))
        let page = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "webp"))
        let app = launchApp(environment: [
            Self.key: "continueReading",
            "COMIC_UI_TEST_SCENARIO": try libraryScenario(),
            "COMIC_UI_TEST_READING": #"{"DSOriginalBird001": 2}"#,
            "COMIC_UI_TEST_PUBLICATION": try String(contentsOf: book, encoding: .utf8),
            "COMIC_UI_TEST_ARTWORK": try Data(contentsOf: page).base64EncodedString()
        ])
        assertReaderTitle("The Weaver and the Seventh Parrot", in: app, timeout: 30)
        XCTAssertTrue(app.buttons["reader.nextPage"].waitForExistence(timeout: Self.wait))
    }

    @MainActor
    func testSearchShowsItsField() throws {
        continueAfterFailure = false
        let app = launchApp(environment: [Self.key: "search", "COMIC_UI_TEST_SCENARIO": try libraryScenario()])
        XCTAssertTrue(app.searchFields.first.waitForExistence(timeout: 30))
    }

    @MainActor
    func testNewComicSignsInFirstThenOpensTheStudio() throws {
        continueAfterFailure = false
        let token = AccountScenario.signIn([AccountScenario.session()])
        let app = launchApp(environment: [
            Self.key: "newComic",
            "COMIC_UI_TEST_SCENARIO": try AccountScenario.json([token] + AccountScenario.comics),
            AccountScenario.personCheckKey: "passes",
            "COMIC_UI_TEST_STUDIO_PAGE": "<!doctype html><title>Studio</title><h1>Studio</h1>"
        ])
        let email = app.textFields["signIn.email"]
        XCTAssertTrue(email.waitForExistence(timeout: 30), "Making a comic needs an account.")
        XCTAssertEqual(app.staticTexts["signIn.reason"].label, "Sign in to make comics. Reading stays free.")
        XCTAssertFalse(app.buttons["workspace.close"].exists, "The Studio waits for the sign-in.")
        email.tap()
        email.typeText("mira@example.com")
        let password = app.secureTextFields["signIn.password"]
        password.tap()
        password.typeText("mira's password\n")
        XCTAssertTrue(app.buttons["workspace.close"].waitForExistence(timeout: 30), "Signed in, the Studio opens.")
    }

    @MainActor
    func testReadToMeReadsTheOpenComic() throws {
        continueAfterFailure = false
        let image = UIGraphicsImageRenderer(size: CGSize(width: 96, height: 32)).pngData { draw in
            UIColor.systemBlue.setFill()
            draw.fill(CGRect(x: 0, y: 0, width: 96, height: 32))
        }
        let app = launchApp(environment: [
            Self.key: "readToMe",
            UITestLaunch.openURLKey: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=0&lang=hi",
            "COMIC_UI_TEST_PUBLICATION": try fullyRecordedFixture(),
            "COMIC_UI_TEST_ARTWORK": image.base64EncodedString(),
            "COMIC_UI_TEST_AUDIO": try silentRecording().base64EncodedString()
        ])
        // The bar comes with the reading, which nobody tapped for in the reader.
        XCTAssertTrue(app.buttons["readToMe.playPause"].waitForExistence(timeout: 45))
    }
}
