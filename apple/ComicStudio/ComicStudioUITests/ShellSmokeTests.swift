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
        XCTAssertTrue(app.buttons["library.toolbar.openShared"].waitToExist(timeout: 15))
        XCTAssertTrue(app.buttons["shell.account"].exists, "The Library's top bar carries the account avatar.")

        let myComics = app.tab("My comics")
        myComics.tap()
        XCTAssertTrue(isShown(myComics))
        XCTAssertTrue(app.buttons["myComics.signIn"].waitToExist(timeout: 15))
        XCTAssertTrue(app.buttons["shell.account"].exists, "My comics' top bar carries the account avatar.")

        app.tab("Search").tap()
        XCTAssertTrue(app.searchFields.first.waitToExist(timeout: 15), "The Search tab shows its field.")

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
        myComics.tap()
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
        let app = launchApp()
        let myComics = app.tab("My comics")
        XCTAssertTrue(myComics.waitToExist(timeout: 15))
        myComics.tap()
        let signIn = app.buttons["myComics.signIn"]
        XCTAssertTrue(signIn.waitToExist(timeout: 15))

        // A comic on this device to push; a Debug build can make one when the simulator has none.
        let item = app.buttons
            .matching(NSPredicate(format: "identifier BEGINSWITH %@", "localLibrary.comic.")).first
        if !item.waitToExist(timeout: 3) {
            app.buttons["myComics.newDraft"].tap()
            let save = app.buttons["localEditor.save"]
            XCTAssertTrue(save.waitToExist(timeout: 15))
            save.tap()
            XCTAssertTrue(item.waitToExist(timeout: 15))
        }
        XCTAssertTrue(waitUntil(item, isHittable: true))
        item.tap()
        XCTAssertTrue(waitUntil(signIn, isHittable: false), "Opening an on-device comic pushes it on My comics' stack.")

        myComics.tap()
        XCTAssertTrue(waitUntil(signIn, isHittable: true), "Tapping the shown tab pops its stack to the root.")
        XCTAssertTrue(isShown(myComics))
    }
}
