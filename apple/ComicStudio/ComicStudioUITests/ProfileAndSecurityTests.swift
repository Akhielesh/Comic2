import UIKit
import XCTest

/// Account's Profile and Security pages, with the account's answers scripted: a taken @name says so, a saved one shows in
/// the Account sheet at once, one that is not saved is thrown away only after a question, a photo is taken away and
/// another one saved, a weak password says so and a good one is taken, and the other devices are signed out after a
/// question. Account's pages are also opened at the largest text size.
final class ProfileAndSecurityTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testANewNameShowsInTheAccountSheetAtOnce() throws {
        continueAfterFailure = false
        let app = try openAccount()
        let row = app.buttons["account.profile"]
        XCTAssertTrue(row.waitToExist(timeout: Self.wait))
        XCTAssertTrue(row.label.contains("Mira Vale"))
        row.tap()

        let name = app.textFields["profile.name"]
        XCTAssertTrue(name.waitToExist(timeout: Self.wait))
        let username = app.textFields["profile.username"]
        XCTAssertEqual(name.label, "Name", "VoiceOver says which field it is.")
        XCTAssertEqual(username.label, "Username")
        XCTAssertEqual(name.value as? String, "Mira Vale")
        XCTAssertEqual(username.value as? String, "mira_draws")
        XCTAssertTrue(app.staticTexts["Shown in every studio. In Stream Studio, family and nursery members see it too."].exists)
        XCTAssertEqual(element("profile.photo", in: app).label, "No photo yet")
        XCTAssertEqual(app.buttons["profile.photo.change"].label, "Add photo")
        XCTAssertFalse(app.buttons["profile.photo.remove"].exists)
        reveal(element("profile.method", in: app), in: app)
        XCTAssertTrue(words(of: element("profile.email", in: app)).contains("mira@example.com"))
        XCTAssertTrue(words(of: element("profile.method", in: app)).contains("Email"))
        XCTAssertFalse(app.buttons["profile.save"].isEnabled, "Nothing has changed yet.")
        attachDesignScreenshot(app, named: "account-profile")
        try auditAccessibility(of: app) { $0.isListRowMovedOffScreen }

        name.tapToType()
        // Return goes on to Username, which brings it out from under the keyboard.
        name.typeText(" Jr\n")
        username.tapToType()
        username.typeText("2\n")
        let problem = element("account.problem", in: app)
        XCTAssertTrue(problem.waitToExist(timeout: Self.wait), "A taken username says so.")
        XCTAssertEqual(problem.label, "That username is taken.")
        XCTAssertEqual(name.value as? String, "Mira Vale Jr", "What was typed stays.")
        username.tapToType()
        username.typeText(XCUIKeyboardKey.delete.rawValue)
        waitForDismissal(of: problem) // Their own username is back, and that one is not taken.
        username.typeText("23\n")
        XCTAssertTrue(element("profile.saved", in: app).waitToExist(timeout: Self.wait))
        XCTAssertFalse(problem.exists)
        waitForDismissal(of: app.buttons["profile.back"]) // With nothing left to save, Back is the system's again.

        app.navigationBars["Profile"].buttons.first.tap()
        XCTAssertTrue(waitUntil(row, isHittable: true))
        XCTAssertTrue(row.label.contains("Mira Vale Jr"), row.label)
        XCTAssertTrue(row.label.contains("@mira_draws23"), row.label)

        // Something typed and not saved is not left behind without a question.
        row.tap()
        XCTAssertTrue(name.waitToExist(timeout: Self.wait))
        name.tapToType()
        name.typeText(" II")
        app.buttons["profile.back"].tap()
        let discard = app.buttons.matching(NSPredicate(format: "label == %@", "Discard")).first
        XCTAssertTrue(discard.waitToExist(timeout: Self.wait), "Back asks before it throws the name away.")
        discard.tap()
        XCTAssertTrue(waitUntil(row, isHittable: true))
        XCTAssertFalse(row.label.contains("II"), row.label)
    }

    @MainActor
    func testAPhotoShowsIsTakenAwayAndAnotherOneIsSaved() throws {
        continueAfterFailure = false
        let picture = UIGraphicsImageRenderer(size: CGSize(width: 300, height: 200)).pngData { draw in
            UIColor.systemBlue.setFill()
            draw.fill(CGRect(x: 0, y: 0, width: 300, height: 200))
            UIColor.white.setFill()
            draw.fill(CGRect(x: 100, y: 50, width: 100, height: 100))
        }
        let app = try openAccount(answers: SecurityScenario.photo,
                                  environment: ["COMIC_UI_TEST_PHOTO": picture.base64EncodedString()])
        open("account.profile", titled: "Profile", in: app)
        let photo = element("profile.photo", in: app)
        XCTAssertTrue(comesTrue(within: Self.wait) { photo.exists && photo.label == "Your photo" })
        let change = app.buttons["profile.photo.change"]
        XCTAssertEqual(change.label, "Change photo")
        attachDesignScreenshot(app, named: "account-profile-photo")

        let remove = app.buttons["profile.photo.remove"]
        remove.tap()
        XCTAssertTrue(comesTrue(within: Self.wait) { photo.label == "No photo yet" })
        XCTAssertFalse(remove.exists, "There is none left to take away.")
        XCTAssertEqual(change.label, "Add photo")

        XCTAssertTrue(comesTrue(within: Self.wait) { change.isEnabled })
        change.tap()
        let problem = element("profile.photo.problem", in: app)
        XCTAssertTrue(problem.waitToExist(timeout: Self.wait), "A photo that is not saved says so.")
        XCTAssertEqual(problem.label, "Couldn’t save your photo right now. Try again.")
        XCTAssertEqual(photo.label, "No photo yet", "What was there before is back.")

        XCTAssertTrue(comesTrue(within: Self.wait) { change.isEnabled })
        change.tap()
        XCTAssertTrue(comesTrue(within: Self.wait) { photo.label == "Your photo" })
        XCTAssertFalse(problem.exists)
        XCTAssertTrue(remove.exists)
    }

    @MainActor
    func testAPasswordChangesAndOtherDevicesAreSignedOut() throws {
        continueAfterFailure = false
        let app = try openAccount()
        let row = app.buttons["account.security"]
        XCTAssertTrue(row.waitToExist(timeout: Self.wait))
        row.tap()

        let password = app.secureTextFields["security.password"]
        XCTAssertTrue(password.waitToExist(timeout: Self.wait))
        XCTAssertTrue(app.staticTexts["At least 8 characters, with letters and numbers."].exists)
        XCTAssertTrue(words(of: element("security.twoStep", in: app)).contains("Off"))
        XCTAssertTrue(app.staticTexts["You can turn it on in Stream Studio, under Settings › Security."].exists,
                      "It says where, as the app cannot do it.")
        attachDesignScreenshot(app, named: "account-security")
        // The one text field on this page is there for the system only, clear and one line long. The address people see
        // over it wraps.
        try auditAccessibility(of: app) { issue in
            issue.isListRowMovedOffScreen
                || (issue.auditType == .textClipped && issue.element?.elementType == .textField)
        }
        password.tapToType()
        password.typeText("harbour lights 7\n")
        let confirm = app.secureTextFields["security.confirm"]
        confirm.tapToType()
        confirm.typeText("harbour lights 7\n")
        let problem = element("account.problem", in: app)
        XCTAssertTrue(problem.waitToExist(timeout: Self.wait), "A weak password says so.")
        XCTAssertEqual(problem.label, "That password is too easy to guess. Choose a longer or less common one.")
        // Both fields kept what was typed, so Return sends it again.
        answerSavePassword(in: app)
        confirm.tapToType()
        confirm.typeText("\n")
        XCTAssertTrue(element("security.changed", in: app).waitToExist(timeout: Self.wait))
        XCTAssertFalse(problem.exists)

        answerSavePassword(in: app)
        let others = app.buttons["security.signOutOthers"]
        reveal(others, in: app)
        others.tap()
        let sure = app.buttons.matching(NSPredicate(
            format: "label == %@ AND identifier != %@", "Sign out other devices", "security.signOutOthers"
        )).first
        XCTAssertTrue(sure.waitToExist(timeout: Self.wait), "Signing the others out asks first.")
        sure.tap()
        let done = app.staticTexts.matching(identifier: "security.others.note")
            .matching(NSPredicate(format: "label == %@", "All other devices have been signed out.")).first
        XCTAssertTrue(done.waitToExist(timeout: Self.wait))

        let device = element("security.device", in: app)
        reveal(device, in: app)
        XCTAssertTrue(device.label.contains("Mac, Chrome"), "The device seen last comes first: \(device.label)")
        XCTAssertTrue(device.label.contains("Last seen"), device.label)
        XCTAssertTrue(element("security.thisDevice", in: app).exists)
    }

    /// The audits leave out list rows from their Dynamic Type check: here each grows and stays inside the screen.
    @MainActor
    func testAccountsPagesAtTheLargestTextSize() throws {
        continueAfterFailure = false
        // The account's person has two-step sign-in on.
        let app = try openAccount(answers: Array(AccountScenario.code([]).prefix(1)),
                                  arguments: UITestLaunch.largestTextArguments)
        open("account.profile", titled: "Profile", in: app)
        assertGrown(app.textFields["profile.name"], over: 50, in: app)
        assertGrown(app.buttons["profile.save"], over: 65, in: app)
        assertGrown(element("profile.email", in: app), over: 100, in: app)
        goBack(from: "Profile", in: app)

        open("account.security", titled: "Security", in: app)
        assertGrown(app.secureTextFields["security.password"], over: 50, in: app)
        assertGrown(app.buttons["security.update"], over: 65, in: app)
        assertGrown(app.staticTexts["Signing in with your password also asks for a code from your authenticator app."],
                    over: 60, in: app)
        assertGrown(element("security.thisDevice", in: app), over: 100, in: app)
        goBack(from: "Security", in: app)

        open("account.reading", titled: "Reading", in: app)
        assertGrown(app.buttons["account.reading.clear"], over: 100, in: app)
        assertGrown(app.buttons["account.reading.settings"], over: 100, in: app)
        goBack(from: "Reading", in: app)

        open("account.help", titled: "Help", in: app)
        assertGrown(app.buttons["account.help.contact"], over: 100, in: app)
        assertGrown(app.buttons["account.help.problem"], over: 100, in: app)
    }

    @MainActor
    private func openAccount(answers: [[String: Any]] = [], environment: [String: String] = [:],
                             arguments: [String] = []) throws -> XCUIApplication {
        // The first route that fits a request answers it.
        let routes = answers + SecurityScenario.routes + AccountScenario.comics
        let app = launchApp(environment: environment.merging([
            "COMIC_UI_TEST_SCENARIO": try AccountScenario.json(routes), AccountScenario.accountKey: "signedIn"
        ]) { _, scenario in scenario }, arguments: arguments)
        let avatar = app.buttons.matching(identifier: "shell.account").first
        XCTAssertTrue(waitUntil(avatar, isHittable: true))
        avatar.tap()
        XCTAssertTrue(app.buttons["account.done"].waitToExist(timeout: Self.wait))
        return app
    }

    @MainActor
    private func element(_ identifier: String, in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: identifier).first
    }

    /// The system may put a row's fact in its label or in its value.
    @MainActor
    private func words(of element: XCUIElement) -> String {
        element.label + " " + (element.value as? String ?? "")
    }

    @MainActor
    private func open(_ page: String, titled title: String, in app: XCUIApplication) {
        let row = app.buttons[page]
        reveal(row, in: app)
        row.tap()
        XCTAssertTrue(app.navigationBars[title].waitToExist(timeout: Self.wait))
    }

    /// Done is there only on the Account sheet itself.
    @MainActor
    private func goBack(from page: String, in app: XCUIApplication) {
        app.navigationBars[page].buttons.first.tap()
        XCTAssertTrue(waitUntil(app.buttons["account.done"], isHittable: true))
    }

    /// `height` is more than the element has at the standard text size, where a row with one line is about 52 points high.
    @MainActor
    private func assertGrown(_ element: XCUIElement, over height: CGFloat, in app: XCUIApplication,
                             line: UInt = #line) {
        for _ in 0..<6 {
            if element.waitToExist(timeout: 3) { break }
            app.swipeUp(velocity: .slow)
        }
        XCTAssertTrue(element.exists, line: line)
        XCTAssertGreaterThan(element.frame.height, height, "It grows with the text size.", line: line)
        XCTAssertGreaterThanOrEqual(element.frame.minX, 0, line: line)
        XCTAssertLessThanOrEqual(element.frame.maxX, app.frame.maxX, "It stays inside the screen.", line: line)
    }

    /// Rows further down a list exist only once they are near the screen.
    @MainActor
    private func reveal(_ element: XCUIElement, in app: XCUIApplication) {
        for _ in 0..<5 {
            if waitUntil(element, isHittable: true, timeout: 3) { break }
            app.swipeUp(velocity: .slow)
        }
        XCTAssertTrue(waitUntil(element, isHittable: true))
    }
}
