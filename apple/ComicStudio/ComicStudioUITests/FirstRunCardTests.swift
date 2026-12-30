import XCTest

/// The card above the Library's shelves that asks a person who has not signed in to make a comic (EXPERIENCE § 3.1 and
/// 4.6.34). Every other test runs without it; COMIC_UI_TEST_FIRST_RUN brings it.
final class FirstRunCardTests: XCTestCase {
    private static let key = "COMIC_UI_TEST_FIRST_RUN"

    @MainActor
    func testItGoesForGoodWhenDismissed() throws {
        continueAfterFailure = false
        let scenario = try libraryScenario()
        let app = launchApp(environment: [Self.key: "fresh", "COMIC_UI_TEST_SCENARIO": scenario])
        let title = app.staticTexts["library.firstRun.title"]
        XCTAssertTrue(title.waitToExist(timeout: 30))
        XCTAssertEqual(title.label, "Make your own comic")
        let read = app.buttons["library.featured"]
        XCTAssertTrue(read.waitToExist(timeout: 15), "There is still something to read.")
        XCTAssertLessThanOrEqual(app.buttons["library.create"].frame.maxY, title.frame.minY, "It is under the masthead.")
        XCTAssertLessThanOrEqual(app.buttons["library.firstRun.start"].frame.maxY, read.frame.minY,
                                 "It is above the shelves.")
        attachDesignScreenshot(app, named: "library-first-run")

        let dismiss = app.buttons["library.firstRun.dismiss"]
        XCTAssertGreaterThanOrEqual(dismiss.frame.width.rounded(), 44)
        XCTAssertGreaterThanOrEqual(dismiss.frame.height.rounded(), 44)
        dismiss.tap()
        waitForDismissal(of: title)
        quitApp(app)

        let again = launchApp(environment: [Self.key: "keep", "COMIC_UI_TEST_SCENARIO": scenario])
        XCTAssertTrue(again.buttons["library.featured"].waitToExist(timeout: 30))
        XCTAssertFalse(again.staticTexts["library.firstRun.title"].exists, "It does not come back at the next launch.")
    }

    @MainActor
    func testGetStartedSignsInThenOpensANewComic() throws {
        continueAfterFailure = false
        let token = AccountScenario.signIn([AccountScenario.session()])
        let app = launchApp(environment: [
            Self.key: "fresh",
            "COMIC_UI_TEST_SCENARIO": try AccountScenario.json([token] + AccountScenario.comics),
            AccountScenario.personCheckKey: "passes"
        ])
        let start = app.buttons["library.firstRun.start"]
        XCTAssertTrue(start.waitToExist(timeout: 30))
        start.tap()
        let email = app.textFields["signIn.email"]
        XCTAssertTrue(email.waitToExist(timeout: 15), "Making a comic needs an account.")
        XCTAssertEqual(app.staticTexts["signIn.reason"].label, "Sign in to make comics. Reading stays free.")
        email.tapToType()
        email.typeText("mira@example.com")
        let password = app.secureTextFields["signIn.password"]
        password.tapToType()
        password.typeText("mira's password\n")
        // The person check starts a process for its page, which a busy Mac can take half a minute over.
        XCTAssertTrue(app.buttons["newComic.continue"].waitToExist(timeout: 90), "Signed in, New comic opens.")
    }

    @MainActor
    func testAtTheLargestTextSizeTheButtonIsUnderTheWords() throws {
        continueAfterFailure = false
        let app = launchApp(environment: [Self.key: "fresh", "COMIC_UI_TEST_SCENARIO": try libraryScenario()],
                            arguments: UITestLaunch.largestTextArguments)
        let title = app.staticTexts["library.firstRun.title"]
        XCTAssertTrue(title.waitToExist(timeout: 30))
        let start = app.buttons["library.firstRun.start"]
        for _ in 0..<4 {
            if waitUntil(start, isHittable: true, timeout: 3) { break }
            app.swipeUp(velocity: .slow)
        }
        XCTAssertTrue(waitUntil(start, isHittable: true))
        XCTAssertLessThanOrEqual(title.frame.maxY, start.frame.minY)
        XCTAssertGreaterThan(start.frame.width, app.frame.width * 0.7, "It is as wide as the card.")
        attachDesignScreenshot(app, named: "library-first-run-largest-text")
    }
}
