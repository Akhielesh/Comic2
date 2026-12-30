import XCTest

/// The Studio asks for the account (bridge `nav.account`) and the app's own Account sheet comes up over it: Studio
/// settings takes the Studio that is there to its settings, and signing out closes the Studio too. The studio is
/// `studio-bridge-fixture.html`.
final class AccountOverStudioTests: XCTestCase {
    private static let wait: TimeInterval = 20

    @MainActor
    func testAccountOpensOverTheStudioAndSigningOutLeavesIt() throws {
        let app = try launchStudioBridgePage()
        let page = app.webViews.staticTexts
        openAccount(over: app)
        app.buttons["account.done"].tap()
        waitForDismissal(of: app.buttons["account.done"])
        XCTAssertTrue(page["Account: success"].waitToExist(timeout: Self.wait), "The page hears that the app has it.")

        openAccount(over: app)
        app.buttons["account.settings"].tap()
        waitForDismissal(of: app.buttons["account.done"])
        XCTAssertTrue(page["Place: ?view=settings"].waitToExist(timeout: Self.wait),
                      "The Studio that is there goes to its settings.\n" + app.debugDescription)
        let close = app.buttons["workspace.close"]
        XCTAssertTrue(close.waitToExist(timeout: Self.wait))

        openAccount(over: app)
        let signOut = app.buttons["account.signOut"]
        // At the end of a list whose rows exist only once they are near the screen.
        for _ in 0..<4 {
            if waitUntil(signOut, isHittable: true, timeout: 3) { break }
            app.swipeUp(velocity: .slow)
        }
        signOut.tap()
        let confirm = app.buttons
            .matching(NSPredicate(format: "label == %@ AND identifier != %@", "Sign out", "account.signOut")).first
        XCTAssertTrue(confirm.waitToExist(timeout: Self.wait), "Signing out asks first.")
        confirm.tap()
        XCTAssertTrue(waitUntil(app.buttons["myComics.newComic"], isHittable: true),
                      "The Studio was opened for a new comic, so My comics is under it.\n" + app.debugDescription)
        XCTAssertFalse(close.exists, "One Studio was open, and it has closed.")
        XCTAssertFalse(app.textFields["signIn.email"].waitToExist(timeout: 3), "Nothing asks them to sign in again.")
        XCTAssertEqual(app.buttons.matching(identifier: "shell.account").first.value as? String, "Signed out")
    }

    @MainActor
    private func openAccount(over app: XCUIApplication) {
        // A page that has just opened agrees on the bridge first.
        XCTAssertTrue(app.webViews.staticTexts["Bridge 2: 6 actions"].waitToExist(timeout: Self.wait))
        let ask = app.webViews.buttons["Open the account"]
        XCTAssertTrue(waitUntil(ask, isHittable: true))
        ask.tap()
        XCTAssertTrue(waitUntil(app.buttons["account.settings"], isHittable: true),
                      "Account comes up over the Studio.\n" + app.debugDescription)
    }
}
