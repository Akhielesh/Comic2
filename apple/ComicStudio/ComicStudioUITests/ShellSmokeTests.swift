import XCTest

/// The shell on every iPhone lane (iOS 17's `tabItem` tab bar, the iOS 18.5 SDK and iOS 26's): three tabs and no
/// Studio tab; New comic asks for the story and then opens the workspace full screen with Close first, and Close
/// returns; tapping the shown tab pops its stack to the root. The network is scripted away and the studio is a test
/// page; only the native frame around it is checked.
final class ShellSmokeTests: XCTestCase {
    @MainActor
    func testThreeTabsAndNoStudioTab() throws {
        continueAfterFailure = false
        let app = launchApp()
        let library = app.tab("Library")
        XCTAssertTrue(library.waitToExist(timeout: 15), "The tab bar never appeared.")
        library.tap()
        XCTAssertTrue(isShown(library))
        XCTAssertTrue(app.buttons["library.filter"].waitToExist(timeout: 15))
        XCTAssertTrue(app.buttons["library.create"].exists, "New comic is beside the filter.")
        XCTAssertTrue(app.buttons["shell.account"].exists, "The Library's top bar carries the account avatar.")

        let myComics = app.tab("My comics")
        show(myComics)
        XCTAssertTrue(app.buttons["myComics.signIn"].waitToExist(timeout: 15))
        XCTAssertTrue(app.buttons["shell.account"].exists, "My comics' top bar carries the account avatar.")
        XCTAssertFalse((myComics.value as? String ?? "").contains(where: \.isNumber), "Signed out, nothing waits.")

        show(app.tab("Search"))
        XCTAssertTrue(app.searchFields.first.waitToExist(timeout: 15), "The Search tab shows its field.")
        XCTAssertTrue(app.openSharedLinkRow.waitToExist(timeout: 15), "A link somebody was sent is opened from here.")

        XCTAssertFalse(app.tabBars.buttons["Studio"].exists, "The studio is a workspace, not a tab.")
        XCTAssertFalse(app.tabBars.buttons["On device"].exists, "On-device comics live in My comics.")
    }

    @MainActor
    func testNewComicOpensTheWorkspaceWithCloseFirst() throws {
        continueAfterFailure = false
        let app = launchApp(environment: [
            AccountScenario.accountKey: "signedIn",
            "COMIC_UI_TEST_STUDIO_PAGE": "<!doctype html><title>Studio</title><h1>Studio</h1>"
        ])
        let myComics = app.tab("My comics")
        XCTAssertTrue(myComics.waitToExist(timeout: 15))
        show(myComics)
        let newComic = app.buttons["myComics.newComic"]
        XCTAssertTrue(newComic.waitToExist(timeout: 15))
        newComic.tap()
        let goOn = app.buttons["newComic.continue"]
        XCTAssertTrue(goOn.waitToExist(timeout: 15), "New comic asks for the story first.")
        XCTAssertFalse(goOn.isEnabled, "There is nothing to open the Studio with yet.")
        attachDesignScreenshot(app, named: "new-comic")
        app.chooseFirstStory()

        let close = app.buttons["workspace.close"]
        XCTAssertTrue(close.waitToExist(timeout: 15), "Continue opens the workspace.")
        XCTAssertTrue(close.isHittable)
        XCTAssertEqual(app.buttons.first.identifier, "workspace.close", "Close Studio comes first.")
        XCTAssertEqual(close.label, "Close Studio")
        // iOS 17 can still report a tab under a SwiftUI full-screen cover as hittable; then the workspace's own frame
        // must cover it.
        let workspace = app.otherElements["workspace"]
        let covered = waitUntil(myComics, isHittable: false)
            || (workspace.exists && myComics.exists && workspace.frame.contains(myComics.frame))
        XCTAssertTrue(covered, "The workspace covers the tabs.")
        attachDesignScreenshot(app, named: "workspace")

        close.tap()
        waitForDismissal(of: close)
        XCTAssertTrue(waitUntil(newComic, isHittable: true), "Close returns to My comics.")
    }

    @MainActor
    func testTappingTheShownTabPopsToItsRoot() throws {
        continueAfterFailure = false
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try libraryScenario()])
        let library = app.tab("Library")
        XCTAssertTrue(library.waitToExist(timeout: 15))
        library.tap()
        // A comic's page keeps the tab bar; a comic kept on this device has the whole screen to itself.
        let about = app.buttons["library.featured.about"]
        XCTAssertTrue(about.waitToExist(timeout: 15))
        XCTAssertTrue(waitUntil(about, isHittable: true))
        about.tap()
        XCTAssertTrue(app.staticTexts["comic.title"].waitToExist(timeout: 15), "About pushes the comic's page on the Library's stack.")
        XCTAssertTrue(waitUntil(about, isHittable: false))

        library.tap()
        XCTAssertTrue(waitUntil(about, isHittable: true), "Tapping the shown tab pops its stack to the root.")
        XCTAssertTrue(isShown(library))
    }
}
