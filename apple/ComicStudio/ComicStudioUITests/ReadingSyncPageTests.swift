import XCTest

/// Sync my reading progress in Account (EXPERIENCE § 4.6.25), with the account's answers scripted: it is off until it is
/// turned on, stays on after the page was left, and goes off only after a question.
final class ReadingSyncPageTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testSyncStaysOnUntilItIsTurnedOffThroughTheQuestion() throws {
        continueAfterFailure = false
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try AccountScenario.json(ReadingSyncScenario.routes + AccountScenario.comics),
            AccountScenario.accountKey: "signedIn"
        ])
        let avatar = app.buttons.matching(identifier: "shell.account").first
        XCTAssertTrue(waitUntil(avatar, isHittable: true))
        avatar.tap()
        let reading = app.buttons["account.reading"]
        XCTAssertTrue(waitUntil(reading, isHittable: true))
        reading.tap()

        let sync = app.switches.matching(identifier: "account.reading.sync").first
        XCTAssertTrue(sync.waitToExist(timeout: Self.wait))
        XCTAssertTrue(comesTrue(within: Self.wait) { sync.isEnabled }, "The switch waits only for the account's answer.")
        XCTAssertEqual(sync.value as? String, "0", "Nothing is synced before the person says so.")
        flip(sync)
        XCTAssertTrue(comesTrue(within: Self.wait) { sync.isEnabled && sync.value as? String == "1" })
        let both = app.staticTexts.matching(identifier: "account.reading.note")
            .matching(NSPredicate(format: "label CONTAINS %@", "and in your account")).first
        XCTAssertTrue(both.waitToExist(timeout: Self.wait), "Clearing now says that it is for the account too.")
        attachDesignScreenshot(app, named: "account-reading-sync")

        app.navigationBars["Reading"].buttons.first.tap()
        XCTAssertTrue(waitUntil(reading, isHittable: true))
        reading.tap()
        XCTAssertTrue(sync.waitToExist(timeout: Self.wait))
        XCTAssertTrue(comesTrue(within: Self.wait) { sync.isEnabled && sync.value as? String == "1" }, "It is still on.")

        flip(sync)
        let turnOff = app.buttons.matching(NSPredicate(format: "label == %@", "Turn off")).first
        XCTAssertTrue(turnOff.waitToExist(timeout: Self.wait), "Turning it off deletes the synced places, so it asks.")
        XCTAssertTrue(app.staticTexts["Turn off sync?"].waitToExist(timeout: Self.wait))
        turnOff.tap()
        waitForDismissal(of: turnOff)
        XCTAssertTrue(comesTrue(within: Self.wait) { sync.isEnabled && sync.value as? String == "0" })
        XCTAssertFalse(app.descendants(matching: .any).matching(identifier: "account.reading.syncLine").first.exists,
                       "Nothing went wrong.")
    }

    /// The row's element may be as wide as the list, and only the control at its end answers a tap.
    @MainActor
    private func flip(_ control: XCUIElement) {
        control.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 0.5)).withOffset(CGVector(dx: -36, dy: 0)).tap()
    }
}
