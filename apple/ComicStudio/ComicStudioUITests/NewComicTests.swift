import XCTest

/// The New comic sheet (EXPERIENCE § 2.2): it keeps what was typed until the Studio opens with it, asks somebody who has
/// not signed in to do that first, and stays out of the way of an Original's look. No network, no paid step.
final class NewComicTests: XCTestCase {
    private static let wait: TimeInterval = 30

    /// At the largest text size, where Continue is under the field and the sheet has to scroll.
    @MainActor
    func testTheStoryStaysWhenTheSheetCloses() {
        continueAfterFailure = false
        let app = launchApp(environment: [AccountScenario.accountKey: "signedIn"],
                            arguments: UITestLaunch.largestTextArguments)
        let create = app.buttons["library.create"]
        XCTAssertTrue(create.waitToExist(timeout: Self.wait))
        create.tap()
        let story = app.descendants(matching: .any).matching(identifier: "newComic.idea").first
        XCTAssertTrue(story.waitToExist(timeout: Self.wait))
        let goOn = app.buttons["newComic.continue"]
        XCTAssertFalse(goOn.isEnabled, "There is nothing to open the Studio with yet.")
        story.tapToType()
        story.typeText("A fox keeps a lighthouse")
        XCTAssertTrue(comesTrue(within: 15) { goOn.isEnabled })
        attachDesignScreenshot(app, named: "new-comic-ax5")

        app.buttons["newComic.cancel"].tap()
        waitForDismissal(of: goOn)
        XCTAssertTrue(waitUntil(create, isHittable: true))
        create.tap()
        XCTAssertTrue(story.waitToExist(timeout: Self.wait))
        XCTAssertEqual(story.value as? String, "A fox keeps a lighthouse", "What was typed is still there.")
        XCTAssertTrue(goOn.isEnabled)
        XCTAssertTrue(app.buttons["newComic.starter.robot-friend"].exists, "The stories are under it.")
    }

    @MainActor
    func testSignedOutItAsksToSignInAndClosingThatChangesNothing() {
        continueAfterFailure = false
        let app = launchApp()
        let myComics = app.tab("My comics")
        XCTAssertTrue(myComics.waitToExist(timeout: Self.wait))
        myComics.tap()
        let newComic = app.buttons["myComics.newComic"]
        XCTAssertTrue(newComic.waitToExist(timeout: Self.wait))
        newComic.tap()
        let reason = app.staticTexts["signIn.reason"]
        XCTAssertTrue(reason.waitToExist(timeout: Self.wait), "Making a comic needs an account.")
        XCTAssertEqual(reason.label, "Sign in to make comics. Reading stays free.")

        app.buttons["signIn.close"].tap()
        waitForDismissal(of: reason)
        XCTAssertTrue(waitUntil(newComic, isHittable: true), "It is back where it was asked.")
        XCTAssertTrue(isShown(myComics))
        XCTAssertFalse(app.buttons["newComic.continue"].exists)
        XCTAssertFalse(app.buttons["workspace.close"].exists)
    }

    /// The look of a comic goes to the Studio directly, once somebody is signed in.
    @MainActor
    func testACoverLendsItsLookAfterSigningIn() throws {
        continueAfterFailure = false
        let library = try JSONSerialization.jsonObject(with: Data(try libraryScenario().utf8)) as? [String: Any]
        let shelves = try XCTUnwrap(library?["routes"] as? [[String: Any]])
        let token = AccountScenario.signIn([AccountScenario.session()])
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try AccountScenario.json([token] + AccountScenario.comics + shelves),
            AccountScenario.personCheckKey: "passes",
            "COMIC_UI_TEST_STUDIO_PAGE": "<!doctype html><title>Studio</title><h1>Studio</h1>"
        ])
        let cover = app.buttons.matching(identifier: "library.comic.DSOriginalBird001").first
        XCTAssertTrue(cover.waitToExist(timeout: Self.wait))
        for _ in 0..<8 {
            if cover.frame.midY < app.frame.maxY - 160 && cover.isHittable { break }
            app.swipeUp(velocity: .slow)
        }
        cover.press(forDuration: 1.2)
        let start = app.comicMenuItem("comic.startLikeThis", named: "Start a comic like this")
        XCTAssertTrue(start.waitToExist(timeout: Self.wait), "A Studio Original lends its look.")
        start.tap()

        let email = app.textFields["signIn.email"]
        XCTAssertTrue(email.waitToExist(timeout: Self.wait), "Making a comic needs an account.")
        email.tapToType()
        email.typeText("mira@example.com")
        let password = app.secureTextFields["signIn.password"]
        password.tapToType()
        password.typeText("mira's password\n")
        let close = app.buttons["workspace.close"]
        XCTAssertTrue(close.waitToExist(timeout: Self.wait), "Signed in, the Studio opens with the look.")
        XCTAssertFalse(app.buttons["newComic.continue"].exists, "The look is the start; nothing else is asked.")
    }
}
