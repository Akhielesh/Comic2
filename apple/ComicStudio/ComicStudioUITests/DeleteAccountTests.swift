import XCTest

/// Delete my account (EXPERIENCE § 3.10, § 4.6.31), with an invented young creator and scripted answers: the word opens
/// the button, closing the sheet forgets it, a refusal keeps the sheet, and then everybody is signed out with the date.
final class DeleteAccountTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testTheAccountIsDeletedOnlyWithTheWord() throws {
        continueAfterFailure = false
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try AccountScenario.json(DeletionScenario.routes),
            AccountScenario.accountKey: "signedIn"
        ])
        let avatar = app.buttons.matching(identifier: "shell.account").first
        XCTAssertTrue(waitUntil(avatar, isHittable: true))
        avatar.tap()
        // At the end of a list whose rows exist only once they are near the screen.
        let row = app.buttons["account.delete"]
        XCTAssertTrue(app.buttons["account.reading"].waitToExist(timeout: Self.wait))
        scroll(app, to: row)
        XCTAssertTrue(comesTrue(within: Self.wait) { row.isEnabled }, "The server says that it can.")
        row.tap()

        let delete = app.buttons["deleteAccount.delete"]
        XCTAssertTrue(delete.waitToExist(timeout: Self.wait), "The sheet is the app's own.")
        let askFirst = app.staticTexts["deleteAccount.askFirst"]
        XCTAssertTrue(askFirst.exists)
        XCTAssertEqual(askFirst.label, "Ask a grown-up before you do this.")
        XCTAssertTrue(app.staticTexts["Your plan stops. Nobody is charged for it again."].exists)
        XCTAssertFalse(delete.isEnabled, "Nothing is deleted without the word.")
        attachDesignScreenshot(app, named: "account-delete")
        // The words scroll under the bar with the button, where the checks that read pixels read the bar.
        let bar = delete.frame.insetBy(dx: -24, dy: -12)
        try auditAccessibility(of: app) { issue in
            guard let element = issue.element, element.identifier != "deleteAccount.delete" else { return false }
            let readsPixels = issue.auditType == .contrast || issue.auditType == .elementDetection
                || issue.auditType == .textClipped
            return readsPixels && element.frame.intersects(bar)
        }

        let word = app.textFields["deleteAccount.word"]
        type("delete", in: word, of: app)
        XCTAssertTrue(delete.isEnabled, "The word counts in any case.")
        let cancel = app.buttons["deleteAccount.cancel"]
        cancel.tap()
        waitForDismissal(of: cancel)
        // The audit tried every text size, which moved the list under the sheet.
        scroll(app, to: row)
        row.tap()
        XCTAssertTrue(delete.waitToExist(timeout: Self.wait))
        XCTAssertFalse(delete.isEnabled, "A typed word is never kept.")

        type("DELETE", in: word, of: app)
        delete.tap()
        let problem = app.descendants(matching: .any).matching(identifier: "deleteAccount.problem").first
        XCTAssertTrue(problem.waitToExist(timeout: Self.wait), "A refusal keeps the sheet and says why.")
        XCTAssertTrue(problem.label.hasPrefix("Your account wasn’t deleted. Deleting an account isn’t available here yet."),
                      problem.label)
        XCTAssertLessThanOrEqual(problem.frame.maxY, delete.frame.minY, "It is said right over the button.")

        XCTAssertTrue(waitUntil(delete, isHittable: true))
        delete.tap()
        waitForDismissal(of: cancel)
        XCTAssertTrue(app.buttons["account.signIn"].waitToExist(timeout: Self.wait), "Nobody is signed in now.")
        let notice = app.staticTexts.matching(NSPredicate(format: "label == %@", DeletionScenario.notice)).first
        XCTAssertTrue(notice.waitToExist(timeout: Self.wait), "The date to come back by stays on the screen.")
        XCTAssertFalse(row.exists)

        app.buttons["account.done"].tap()
        let line = app.staticTexts["library.signedOut"]
        XCTAssertTrue(line.waitToExist(timeout: Self.wait), "The Library says it too, where they come back to.")
        XCTAssertEqual(line.label, DeletionScenario.notice)
        let signIn = app.buttons["library.signedOut.signIn"]
        XCTAssertTrue(waitUntil(signIn, isHittable: true))
        attachDesignScreenshot(app, named: "library-signed-out")
        signIn.tap()
        XCTAssertTrue(app.textFields["signIn.email"].waitToExist(timeout: Self.wait), "The way back is right there.")
    }

    /// The row is there for everybody signed in. Without an answer it says what it needs, and where the server cannot do
    /// it yet, support does.
    @MainActor
    func testTheRowIsAlwaysThereAndSaysWhatItCanDo() throws {
        continueAfterFailure = false
        var app = try openAccount(deletion: ["status": 404, "body": ["error": ["code": "NOT_FOUND"]]])
        var row = app.buttons["account.delete"]
        scroll(app, to: row)
        XCTAssertTrue(comesTrue(within: Self.wait) { row.label.contains("Needs a connection") }, row.label)
        XCTAssertFalse(row.isEnabled)
        attachDesignScreenshot(app, named: "account-delete-unknown")

        app = try openAccount(deletion: ["status": 200, "body": ["available": false, "state": "none"] as [String: Any]],
                              arguments: UITestLaunch.largestTextArguments)
        row = app.buttons["account.delete"]
        scroll(app, to: row, swipes: 16)
        XCTAssertTrue(comesTrue(within: Self.wait) { row.isEnabled })
        attachDesignScreenshot(app, named: "account-delete-largest-text")
        row.tap()
        let question = app.alerts["Deleting an account isn’t available yet."]
        XCTAssertTrue(question.waitToExist(timeout: Self.wait), "A tap says so, in the server's own words.")
        XCTAssertTrue(question.staticTexts["Contact support and we’ll do it for you."].exists)
        XCTAssertTrue(question.buttons["Contact support"].exists)
        attachDesignScreenshot(app, named: "account-delete-not-yet")
        question.buttons["Cancel"].tap()
        waitForDismissal(of: question)
        XCTAssertFalse(app.buttons["deleteAccount.delete"].exists)
    }

    @MainActor
    private func openAccount(deletion answer: [String: Any], arguments: [String] = []) throws -> XCUIApplication {
        let route: [String: Any] = ["method": "GET", "host": "dreamstreamstudio.ai", "path": "/api/account/deletion",
                                    "steps": [answer]]
        // The first route that fits a request answers it.
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try AccountScenario.json([route] + AccountScenario.comics),
            AccountScenario.accountKey: "signedIn"
        ], arguments: arguments)
        let avatar = app.buttons.matching(identifier: "shell.account").first
        XCTAssertTrue(waitUntil(avatar, isHittable: true))
        avatar.tap()
        XCTAssertTrue(app.buttons["account.done"].waitToExist(timeout: Self.wait))
        return app
    }

    @MainActor
    private func type(_ text: String, in field: XCUIElement, of app: XCUIApplication) {
        XCTAssertTrue(field.waitToExist(timeout: Self.wait))
        scroll(app, to: field)
        field.tapToType()
        field.typeText(text)
    }

    @MainActor
    private func scroll(_ app: XCUIApplication, to element: XCUIElement, swipes: Int = 6) {
        for _ in 0..<swipes {
            if waitUntil(element, isHittable: true, timeout: 3) { break }
            app.swipeUp(velocity: .slow)
        }
        XCTAssertTrue(element.waitToExist(timeout: Self.wait))
    }
}
