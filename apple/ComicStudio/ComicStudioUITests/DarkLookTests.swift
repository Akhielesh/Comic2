import XCTest

/// The app in the dark (EXPERIENCE § 9.1): each of its main screens follows the device, and is attached to be looked at.
/// The reader has a room of its own, whose paper stays, so it is only attached. The studio in the dark is in
/// `StudioWaitingTests`, a series' page in `SeriesLinkTests`.
final class DarkLookTests: XCTestCase {
    @MainActor
    func testTheLibraryAndAComicInTheDark() throws {
        continueAfterFailure = false
        let page = try XCTUnwrap(Bundle(for: DarkLookTests.self).url(forResource: "OriginalParrotPage", withExtension: "webp"))
        let app = launchApp(environment: UITestLook.dark.environment.merging([
            "COMIC_UI_TEST_SCENARIO": try libraryScenario(),
            "COMIC_UI_TEST_PUBLICATION": try parrotInSixPages(),
            "COMIC_UI_TEST_ARTWORK": try Data(contentsOf: page).base64EncodedString()
        ]) { _, new in new })
        let library = app.tab("Library")
        XCTAssertTrue(library.waitToExist(timeout: 15))
        library.tap()
        XCTAssertTrue(app.buttons["library.featured"].waitToExist(timeout: 15))
        XCTAssertTrue(isDark(app), "The Library")
        attachDesignScreenshot(app, named: "dark-library")

        show(app.tab("My comics"))
        let signIn = app.buttons["myComics.signIn"]
        XCTAssertTrue(signIn.waitToExist(timeout: 15))
        XCTAssertTrue(isDark(app), "My comics, signed out")
        attachDesignScreenshot(app, named: "dark-my-comics-signed-out")

        show(app.tab("Search"))
        XCTAssertTrue(app.staticTexts["Browse by style"].waitToExist(timeout: 15))
        XCTAssertTrue(isDark(app), "Search")
        attachDesignScreenshot(app, named: "dark-search")

        show(app.tab("Library"))
        let cover = app.buttons.matching(identifier: "library.comic.DSOriginalBird001").first
        bringCoverIntoReach(cover, in: app)
        cover.tap()
        let read = app.buttons["comic.read"]
        XCTAssertTrue(waitUntil(read, isHittable: true))
        XCTAssertTrue(isDark(app), "A comic's page")
        attachDesignScreenshot(app, named: "dark-comic-page")
        read.tap()
        XCTAssertTrue(app.buttons["reader.nextPage"].waitToExist(timeout: 30))
        attachDesignScreenshot(app, named: "dark-reader")
    }

    @MainActor
    func testMyComicsAndAccountInTheDark() throws {
        continueAfterFailure = false
        let app = launchApp(environment: UITestLook.dark.environment.merging([
            "COMIC_UI_TEST_SCENARIO": try AccountScenario.json(AccountScenario.comics),
            AccountScenario.accountKey: "signedIn", "COMIC_UI_TEST_ON_DEVICE": "[]"
        ]) { _, new in new })
        let myComics = app.tab("My comics")
        XCTAssertTrue(myComics.waitToExist(timeout: 15))
        show(myComics)
        XCTAssertTrue(app.myComic(AccountScenario.marketID).waitToExist(timeout: 15))
        XCTAssertTrue(isDark(app), "My comics")
        attachDesignScreenshot(app, named: "dark-my-comics")

        let avatar = app.buttons.matching(identifier: "shell.account").first
        XCTAssertTrue(waitUntil(avatar, isHittable: true))
        avatar.tap()
        let done = app.buttons["account.done"]
        XCTAssertTrue(done.waitToExist(timeout: 15))
        XCTAssertTrue(isDark(app), "Account")
        attachDesignScreenshot(app, named: "dark-account")
        done.tap()
        waitForDismissal(of: done)

        show(app.tab("Library"))
        let create = app.buttons["library.create"]
        XCTAssertTrue(waitUntil(create, isHittable: true))
        create.tap()
        XCTAssertTrue(app.buttons["newComic.continue"].waitToExist(timeout: 15))
        XCTAssertTrue(isDark(app), "New comic")
        attachDesignScreenshot(app, named: "dark-new-comic")
    }
}
