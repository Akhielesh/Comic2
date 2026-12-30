import XCTest

/// Signing in inside the app (EXPERIENCE § 3.2, 3.5, 3.9), with the account service and the person check scripted: from
/// My comics with a wrong password first, then in, then out again from Account, with what that does to a young creator's
/// Library; the two-step code that an earlier launch still owed, which goes by itself at its sixth digit and never
/// twice; a refused password, which is gone after Forgot password; and the form at the largest text size, where Sign in
/// is in the page. "Use a different sign-in" on the code step is the way to the form without its keyboard.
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
        let submit = app.buttons["signIn.submit"]
        XCTAssertTrue(submit.exists)
        XCTAssertEqual(email.label, "Email", "VoiceOver says which field it is.")
        XCTAssertEqual(app.secureTextFields["signIn.password"].label, "Password")
        XCTAssertFalse(app.buttons["signIn.google"].exists, "Google never shows without Apple.")
        XCTAssertTrue(isTyped(in: email, of: app), "The keyboard comes up with the form.")
        XCTAssertTrue(isOverTheKeyboard(submit, in: app), "Sign in is in sight while somebody types.")
        attachDesignScreenshot(app, named: "sign-in")

        email.typeText("mira@example.com")
        let password = app.secureTextFields["signIn.password"]
        password.tapToType()
        password.typeText("not the one\n")
        let problem = app.descendants(matching: .any).matching(identifier: "signIn.problem").first
        XCTAssertTrue(problem.waitToExist(timeout: 15), "A wrong password says so.")
        XCTAssertEqual(problem.label, "That email and password don’t match.")
        XCTAssertTrue(comesTrue(within: 15) { problem.frame.maxY <= submit.frame.minY },
                      "It is said under the field, and the bar with Sign in does not cover it.")
        XCTAssertTrue(isOverTheKeyboard(problem, in: app), "Nor does the keyboard.")
        XCTAssertEqual(email.value as? String, "mira@example.com", "What was typed stays.")

        answerSavePassword(in: app)
        XCTAssertTrue(waitUntil(password, isHittable: true),
                      "Nothing covers the form for another try. Accessibility tree:\n" + app.debugDescription)
        password.tapToType()
        password.typeText("mira's password")
        XCTAssertTrue(isOverTheKeyboard(submit, in: app))
        XCTAssertTrue(waitUntil(submit, isHittable: true))
        submit.tap()
        waitForDismissal(of: email)
        let market = app.myComic(AccountScenario.marketID)
        XCTAssertTrue(market.waitToExist(timeout: 15), "Signed in, My comics shows the person's comics.")

        answerSavePassword(in: app)
        app.tab("Library").tap()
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
        app.tab("Library").tap()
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
    func testARefusedPasswordIsGoneAfterForgotPassword() throws {
        continueAfterFailure = false
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try AccountScenario.json([
                AccountScenario.signIn([AccountScenario.wrongPassword])
            ]),
            AccountScenario.accountKey: "owesCode",
            AccountScenario.personCheckKey: "passes"
        ])
        useADifferentSignIn(in: app)
        let email = app.textFields["signIn.email"]
        let password = app.secureTextFields["signIn.password"]
        let submit = app.buttons["signIn.submit"]
        XCTAssertTrue(comesTrue(within: 15) { app.buttons["signIn.create"].frame.maxY <= submit.frame.minY },
                      "Sign in stands in a bar under the page.")
        attachDesignScreenshot(app, named: "sign-in-without-keyboard")
        // The largest text sizes, which the audit goes through too, move the button from the bar into the page. The audit
        // takes one that has gone from the bar for words that stop growing; the test below looks at it at that size.
        try auditAccessibility(of: app) { issue in
            issue.isListRowMovedOffScreen && issue.element.map { $0.label == "Sign in" } ?? true
        }

        addTeardownBlock { MainActor.assumeIsolated { XCUIDevice.shared.appearance = .light } }
        XCUIDevice.shared.appearance = .dark
        let empty = password.value as? String
        email.tapToType()
        email.typeText("mira@example.com")
        password.tapToType()
        password.typeText("not the one\n")
        let problem = app.descendants(matching: .any).matching(identifier: "signIn.problem").first
        XCTAssertTrue(problem.waitToExist(timeout: 15))
        XCTAssertNotEqual(password.value as? String, empty, "It stays for another try.")
        attachDesignScreenshot(app, named: "sign-in-refused-dark")

        answerSavePassword(in: app)
        let forgot = app.buttons["signIn.forgot"]
        bringIntoReach(forgot, of: app) { submit.frame.minY }
        forgot.tap()
        closeSafariSheet(app)
        let note = app.staticTexts["signIn.note"]
        XCTAssertTrue(note.waitToExist(timeout: 15))
        XCTAssertEqual(note.label, "Once your password is changed, sign in here.")
        XCTAssertTrue(comesTrue(within: 15) { password.value as? String == empty }, "The refused password is gone.")
        XCTAssertEqual(email.value as? String, "mira@example.com", "The address stays.")
    }

    @MainActor
    func testACheckThatCannotRunSaysSoOverTheButton() throws {
        continueAfterFailure = false
        let app = launchApp(environment: [
            AccountScenario.accountKey: "owesCode",
            AccountScenario.personCheckKey: "fails"
        ])
        useADifferentSignIn(in: app)
        let email = app.textFields["signIn.email"]
        email.tapToType()
        email.typeText("mira@example.com")
        let password = app.secureTextFields["signIn.password"]
        let empty = password.value as? String
        password.tapToType()
        password.typeText("mira's password")
        // Return would send the keyboard away by itself; a tap on the button leaves it up.
        let submit = app.buttons["signIn.submit"]
        XCTAssertTrue(waitUntil(submit, isHittable: true))
        submit.tap()
        // The check is tried again quietly, a few seconds apart, before anything is said.
        let retry = app.buttons["signIn.check.retry"]
        XCTAssertTrue(comesTrue(within: 90) {
            retry.exists && self.keyboardTop(in: app) == nil && retry.frame.maxY <= submit.frame.minY
        }, "The line and its Try again are not under the keyboard or the bar.")
        XCTAssertNotEqual(password.value as? String, empty, "The password stays for the next try.")
        attachDesignScreenshot(app, named: "sign-in-check-failed")
    }

    @MainActor
    func testAtTheLargestTextSizeTheButtonIsInThePage() throws {
        continueAfterFailure = false
        addTeardownBlock { MainActor.assumeIsolated { XCUIDevice.shared.appearance = .light } }
        XCUIDevice.shared.appearance = .dark
        let app = launchApp(environment: [AccountScenario.accountKey: "owesCode"],
                            arguments: UITestLaunch.largestTextArguments)
        useADifferentSignIn(in: app)
        attachDesignScreenshot(app, named: "sign-in-largest-text")
        let email = app.textFields["signIn.email"]
        let submit = app.buttons["signIn.submit"]
        XCTAssertTrue(comesTrue(within: 15) {
            app.secureTextFields["signIn.password"].frame.maxY <= submit.frame.minY
                && submit.frame.maxY <= app.buttons["signIn.create"].frame.minY
        }, "A bar would leave no room for the fields, so Sign in is under them.")
        XCTAssertGreaterThan(submit.frame.height, 65, "It grows with the text.")
        bringIntoReach(submit, of: app) { self.keyboardTop(in: app) ?? app.frame.maxY }
        submit.tap()

        let problem = app.descendants(matching: .any).matching(identifier: "signIn.problem").first
        XCTAssertTrue(problem.waitToExist(timeout: 15), "The button works from there.")
        XCTAssertEqual(problem.label, "Enter your full email address.")
        XCTAssertTrue(isTyped(in: email, of: app), "The field that fixes it has the keyboard.")
        XCTAssertTrue(isOverTheKeyboard(problem, in: app), "The line is in sight with it.")
        attachDesignScreenshot(app, named: "sign-in-largest-text-refused")
    }

    /// From the code step an earlier launch still owed to the form for email and password.
    @MainActor
    private func useADifferentSignIn(in app: XCUIApplication) {
        XCTAssertTrue(app.textFields["signIn.code"].waitToExist(timeout: 20))
        let different = app.buttons["signIn.different"]
        XCTAssertTrue(different.waitToExist(timeout: 15))
        bringIntoReach(different, of: app) { self.keyboardTop(in: app) ?? app.frame.maxY }
        different.tap()
        XCTAssertTrue(app.textFields["signIn.email"].waitToExist(timeout: 15))
        XCTAssertTrue(comesTrue(within: 15) { self.keyboardTop(in: app) == nil }, "The code's keyboard goes with it.")
    }

    /// Whether the keyboard types into `field`. Nobody has to have tapped it.
    @MainActor
    private func isTyped(in field: XCUIElement, of app: XCUIApplication) -> Bool {
        let typedInto = app.descendants(matching: .any).matching(NSPredicate(format: "hasKeyboardFocus == 1")).first
        return comesTrue(within: 15) { typedInto.exists && typedInto.frame.intersects(field.frame) }
    }

    /// Where the keyboard begins. With a hardware keyboard there is none on screen, and iOS's question about the password
    /// sends this one away: one look says both. One that has just left is still in the list, with nothing to show at the
    /// screen's corner.
    @MainActor
    private func keyboardTop(in app: XCUIApplication) -> CGFloat? {
        guard let keyboard = try? app.keyboards.first.snapshot(), keyboard.frame.minY > 0,
              keyboard.frame.minY < app.frame.maxY else { return nil }
        return keyboard.frame.minY
    }

    @MainActor
    private func isOverTheKeyboard(_ element: XCUIElement, in app: XCUIApplication) -> Bool {
        comesTrue(within: 15) { element.frame.maxY <= self.keyboardTop(in: app) ?? app.frame.maxY }
    }

    /// Scrolls the sheet until `button` is clear of its navigation bar and of what begins at `bottom`: XCTest also calls
    /// one hittable that lies under the bar with Sign in or under the keyboard. Each drag stops before the finger lifts.
    @MainActor
    private func bringIntoReach(_ button: XCUIElement, of app: XCUIApplication, over bottom: () -> CGFloat) {
        let top = app.navigationBars["Sign in"].frame.maxY
        func isInReach() -> Bool { button.frame.minY >= top && button.frame.maxY <= bottom() && button.isHittable }
        for _ in 0..<12 {
            if isInReach() { return }
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.45))
                .press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)),
                       withVelocity: .slow, thenHoldForDuration: 0.2)
        }
        XCTAssertTrue(isInReach(), "\(button) is not in reach.")
    }

    /// Done; where a system version shows it differently, a drag down from the sheet's top edge closes it the same way.
    @MainActor
    private func closeSafariSheet(_ app: XCUIApplication) {
        let sheet = app.descendants(matching: .any).matching(identifier: "safariSheet").first
        // Safari's own process can take several seconds to start on a CI simulator.
        XCTAssertTrue(sheet.waitToExist(timeout: 30), "Forgot password opens a web page.")
        let done = app.buttons["Done"]
        if done.waitToExist(timeout: 15) {
            done.tap()
        } else {
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.1))
                .press(forDuration: 0.2, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.95)))
        }
        waitForDismissal(of: sheet)
    }

    @MainActor
    private func openMyComics(in app: XCUIApplication) {
        let myComics = app.tab("My comics")
        XCTAssertTrue(myComics.waitToExist(timeout: 15))
        myComics.tap()
    }
}
