import XCTest

/// Signing in inside the app (EXPERIENCE § 3.2, 3.5, 3.9), with the account service and the person check scripted: from
/// My comics with a wrong password first, then in, then out again from Account, with what that does to a young creator's
/// Library; and the two-step code that an earlier launch still owed, which goes by itself at its sixth digit and never
/// twice.
final class SignInTests: XCTestCase {
    @MainActor
    func testSignInFromMyComicsAndSignOutFromAccount() throws {
        continueAfterFailure = false
        let token = AccountScenario.signIn([AccountScenario.wrongPassword, AccountScenario.session()])
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try AccountScenario.json([token, AccountScenario.youngCreator]
                                                               + AccountScenario.comics),
            AccountScenario.personCheckKey: "passes"
        ])
        openMyComics(in: app)
        let signIn = app.buttons["myComics.signIn"]
        XCTAssertTrue(signIn.waitToExist(timeout: 15))
        signIn.tap()

        let email = app.textFields["signIn.email"]
        XCTAssertTrue(email.waitToExist(timeout: 15), "Sign in opens the native sheet.")
        XCTAssertTrue(app.buttons["signIn.submit"].exists)
        XCTAssertEqual(email.label, "Email", "VoiceOver says which field it is.")
        XCTAssertEqual(app.secureTextFields["signIn.password"].label, "Password")
        XCTAssertFalse(app.buttons["signIn.google"].exists, "Google never shows without Apple.")
        attachDesignScreenshot(app, named: "sign-in")
        try auditAccessibility(of: app)

        email.tapToType()
        email.typeText("mira@example.com")
        let password = app.secureTextFields["signIn.password"]
        password.tapToType()
        password.typeText("not the one\n")
        let problem = app.descendants(matching: .any).matching(identifier: "signIn.problem").first
        XCTAssertTrue(problem.waitToExist(timeout: 15), "A wrong password says so.")
        XCTAssertEqual(problem.label, "That email and password don’t match.")
        XCTAssertLessThanOrEqual(problem.frame.maxY, app.buttons["signIn.submit"].frame.minY,
                                 "It is said under the field, not after the last link.")
        // With a hardware keyboard there is none on screen, and iOS's question about the password sends this one away:
        // one look says both. One that has just left is still in the list, with nothing to show at the screen's corner.
        if let keyboard = try? app.keyboards.first.snapshot(), keyboard.frame.minY > 0 {
            XCTAssertLessThanOrEqual(problem.frame.maxY, keyboard.frame.minY, "The keyboard does not cover it.")
        }
        XCTAssertEqual(email.value as? String, "mira@example.com", "What was typed stays.")

        answerSavePassword(in: app)
        XCTAssertTrue(waitUntil(password, isHittable: true),
                      "Nothing covers the form for another try. Accessibility tree:\n" + app.debugDescription)
        password.tapToType()
        password.typeText("mira's password\n")
        waitForDismissal(of: email)
        let market = app.myComic(AccountScenario.marketID)
        XCTAssertTrue(market.waitToExist(timeout: 15), "Signed in, My comics shows the person's comics.")

        answerSavePassword(in: app)
        show(app.tab("Library"))
        let filter = app.buttons["library.filter"]
        XCTAssertTrue(filter.waitToExist(timeout: 15))
        XCTAssertTrue(comesTrue(within: 15) { filter.value as? String == "Kids-friendly" },
                      "A young creator's Library starts with the kids-friendly comics.")
        openMyComics(in: app)
        XCTAssertTrue(waitUntil(market, isHittable: true))
        app.buttons.matching(identifier: "shell.account").first.tap()
        XCTAssertTrue(app.buttons["account.settings"].waitToExist(timeout: 15))
        attachDesignScreenshot(app, named: "account-signed-in")
        // At the end of a list whose rows exist only once they are near the screen.
        let signOut = app.buttons["account.signOut"]
        for _ in 0..<4 {
            if waitUntil(signOut, isHittable: true, timeout: 3) { break }
            app.swipeUp(velocity: .slow)
        }
        XCTAssertTrue(signOut.waitToExist(timeout: 15))
        signOut.tap()
        let confirm = app.buttons
            .matching(NSPredicate(format: "label == %@ AND identifier != %@", "Sign out", "account.signOut")).first
        XCTAssertTrue(confirm.waitToExist(timeout: 15), "Signing out asks first.")
        confirm.tap()
        XCTAssertTrue(app.buttons["account.signIn"].waitToExist(timeout: 15))
        app.buttons["account.done"].tap()
        XCTAssertTrue(app.staticTexts["myComics.signedOut"].waitToExist(timeout: 15))
        XCTAssertFalse(market.exists, "Nothing of the account's comics stays on screen.")
        show(app.tab("Library"))
        XCTAssertTrue(filter.waitToExist(timeout: 15))
        XCTAssertEqual(filter.value as? String, "All comics", "Nor does its filter.")
        XCTAssertFalse(app.staticTexts["library.signedOut"].exists, "They signed out themselves, so there is nothing to say.")
    }

    @MainActor
    func testTheTwoStepCodeStillDueComesBack() throws {
        continueAfterFailure = false
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try AccountScenario.json(
                AccountScenario.code([AccountScenario.wrongCode, AccountScenario.session(twoStep: true)])
                    + AccountScenario.comics
            ),
            AccountScenario.accountKey: "owesCode"
        ])
        let code = app.textFields["signIn.code"]
        XCTAssertTrue(code.waitToExist(timeout: 20), "The code step comes back at the next launch.")
        attachDesignScreenshot(app, named: "sign-in-code")
        code.tapToType()
        code.typeText("123456")
        let problem = app.descendants(matching: .any).matching(identifier: "signIn.problem").first
        XCTAssertTrue(problem.waitToExist(timeout: 15), "The sixth digit sends the code.")
        XCTAssertEqual(problem.label, "That code didn’t work.")
        // The next code sent would be taken, so the step only stays when these digits are not sent again.
        code.tapToType()
        code.typeText("123456")
        XCTAssertFalse(waitUntil(code, isHittable: false, timeout: 3), "Refused digits are not sent twice.")
        XCTAssertTrue(problem.exists)
        code.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 6))
        code.typeText("654321")
        waitForDismissal(of: code)

        openMyComics(in: app)
        XCTAssertTrue(app.myComic(AccountScenario.marketID).waitToExist(timeout: 15))
    }

    @MainActor
    private func openMyComics(in app: XCUIApplication) {
        let myComics = app.tab("My comics")
        XCTAssertTrue(myComics.waitToExist(timeout: 15))
        show(myComics)
    }
}
