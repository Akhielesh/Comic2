import XCTest

/// Account's Profile and Security pages, with the account's answers scripted: a taken @name says so, a saved one shows in
/// the Account sheet at once, a weak password says so and a good one is taken, and the other devices are signed out
/// after a question.
final class ProfileAndSecurityTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testANewNameShowsInTheAccountSheetAtOnce() throws {
        continueAfterFailure = false
        let app = try openAccount()
        let row = app.buttons["account.profile"]
        XCTAssertTrue(row.waitForExistence(timeout: Self.wait))
        XCTAssertTrue(row.label.contains("Mira Vale"))
        row.tap()

        let name = app.textFields["profile.name"]
        XCTAssertTrue(name.waitForExistence(timeout: Self.wait))
        let username = app.textFields["profile.username"]
        XCTAssertEqual(name.label, "Name", "VoiceOver says which field it is.")
        XCTAssertEqual(username.label, "Username")
        XCTAssertEqual(name.value as? String, "Mira Vale")
        XCTAssertEqual(username.value as? String, "mira_draws")
        XCTAssertTrue(element("profile.email", in: app).label.contains("mira@example.com"))
        XCTAssertTrue(element("profile.method", in: app).label.contains("Using email"))
        XCTAssertFalse(app.buttons["profile.save"].isEnabled, "Nothing has changed yet.")
        attachDesignScreenshot(app, named: "account-profile")
        try auditAccessibility(of: app)

        name.tap()
        name.typeText(" Jr")
        username.tap()
        username.typeText("2\n")
        let problem = element("account.problem", in: app)
        XCTAssertTrue(problem.waitForExistence(timeout: Self.wait), "A taken username says so.")
        XCTAssertEqual(problem.label, "That username is taken.")
        XCTAssertEqual(name.value as? String, "Mira Vale Jr", "What was typed stays.")
        username.tap()
        username.typeText(XCUIKeyboardKey.delete.rawValue)
        waitForDismissal(of: problem) // Their own username is back, and that one is not taken.
        username.typeText("23\n")
        XCTAssertTrue(element("profile.saved", in: app).waitForExistence(timeout: Self.wait))
        XCTAssertFalse(problem.exists)

        app.navigationBars["Profile"].buttons.first.tap()
        XCTAssertTrue(waitUntil(row, isHittable: true))
        XCTAssertTrue(row.label.contains("Mira Vale Jr"), row.label)
        XCTAssertTrue(row.label.contains("@mira_draws23"), row.label)
    }

    @MainActor
    func testAPasswordChangesAndOtherDevicesAreSignedOut() throws {
        continueAfterFailure = false
        let app = try openAccount()
        let row = app.buttons["account.security"]
        XCTAssertTrue(row.waitForExistence(timeout: Self.wait))
        row.tap()

        let password = app.secureTextFields["security.password"]
        XCTAssertTrue(password.waitForExistence(timeout: Self.wait))
        attachDesignScreenshot(app, named: "account-security")
        try auditAccessibility(of: app)
        password.tap()
        password.typeText("harbour lights 7\n")
        let confirm = app.secureTextFields["security.confirm"]
        confirm.tap()
        confirm.typeText("harbour lights 7\n")
        let problem = element("account.problem", in: app)
        XCTAssertTrue(problem.waitForExistence(timeout: Self.wait), "A weak password says so.")
        XCTAssertEqual(problem.label, "That password is too easy to guess. Choose a longer or less common one.")
        // Both fields kept what was typed, so Return sends it again.
        confirm.tap()
        confirm.typeText("\n")
        XCTAssertTrue(element("security.changed", in: app).waitForExistence(timeout: Self.wait))
        XCTAssertFalse(problem.exists)

        let others = app.buttons["security.signOutOthers"]
        reveal(others, in: app)
        others.tap()
        let sure = app.buttons.matching(NSPredicate(
            format: "label == %@ AND identifier != %@", "Sign out other devices", "security.signOutOthers"
        )).first
        XCTAssertTrue(sure.waitForExistence(timeout: Self.wait), "Signing the others out asks first.")
        sure.tap()
        let done = app.staticTexts.matching(identifier: "security.others.note")
            .matching(NSPredicate(format: "label == %@", "All other devices have been signed out.")).first
        XCTAssertTrue(done.waitForExistence(timeout: Self.wait))

        let device = element("security.device", in: app)
        reveal(device, in: app)
        XCTAssertTrue(device.label.contains("Mac, Chrome"), "The device seen last comes first: \(device.label)")
        XCTAssertTrue(device.label.contains("Last seen"), device.label)
        XCTAssertTrue(element("security.thisDevice", in: app).exists)
    }

    @MainActor
    private func openAccount() throws -> XCUIApplication {
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try AccountScenario.json(SecurityScenario.routes + AccountScenario.comics),
            AccountScenario.accountKey: "signedIn"
        ])
        let avatar = app.buttons.matching(identifier: "shell.account").first
        XCTAssertTrue(waitUntil(avatar, isHittable: true))
        avatar.tap()
        return app
    }

    @MainActor
    private func element(_ identifier: String, in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: identifier).first
    }

    /// Rows further down a list exist only once they are near the screen.
    @MainActor
    private func reveal(_ element: XCUIElement, in app: XCUIApplication) {
        for _ in 0..<5 where !element.exists || !element.isHittable {
            app.swipeUp(velocity: .slow)
        }
        XCTAssertTrue(element.waitForExistence(timeout: Self.wait))
    }
}
