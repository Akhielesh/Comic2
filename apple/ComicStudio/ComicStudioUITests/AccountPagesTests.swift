import XCTest

/// Account's own pages (EXPERIENCE § 4.6.23, 4.6.25, 4.6.29), signed out and with no network: a comic read on this device
/// leaves a place, Clear reading history asks first and then forgets it, the reader's settings are there away from any
/// comic, and Help writes the two emails.
final class AccountPagesTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testReadingHistoryClearsAndHelpIsThere() throws {
        continueAfterFailure = false
        let bundle = Bundle(for: AccountPagesTests.self)
        let book = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "json"))
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/DSOriginalBird001?p=2&lang=en",
                               publication: try String(contentsOf: book, encoding: .utf8))
        // The place is kept once the pages are there.
        XCTAssertTrue(app.buttons["reader.nextPage"].waitToExist(timeout: 30))
        let close = app.buttons["sharedLink.close"]
        XCTAssertTrue(close.waitToExist(timeout: Self.wait))
        close.tap()
        waitForDismissal(of: close)

        let avatar = app.buttons.matching(identifier: "shell.account").first
        XCTAssertTrue(waitUntil(avatar, isHittable: true))
        avatar.tap()
        let reading = app.buttons["account.reading"]
        XCTAssertTrue(reading.waitToExist(timeout: Self.wait), "Reading works signed out too.")
        XCTAssertTrue(app.buttons["account.signIn"].exists)
        XCTAssertFalse(app.buttons["account.signOut"].exists)
        attachDesignScreenshot(app, named: "account-signed-out")
        reading.tap()

        let clear = app.buttons["account.reading.clear"]
        XCTAssertTrue(clear.waitToExist(timeout: Self.wait))
        XCTAssertTrue(clear.isEnabled, "The comic just read left a place to forget.")
        attachDesignScreenshot(app, named: "account-reading")
        try auditAccessibility(of: app) { $0.isListRowMovedOffScreen }
        clear.tap()
        let confirm = app.buttons.matching(NSPredicate(
            format: "label == %@ AND identifier != %@", "Clear reading history", "account.reading.clear"
        )).first
        XCTAssertTrue(confirm.waitToExist(timeout: Self.wait), "Clearing asks first.")
        confirm.tap()
        let cleared = app.staticTexts.matching(identifier: "account.reading.note")
            .matching(NSPredicate(format: "label == %@", "Your reading history is clear.")).first
        XCTAssertTrue(cleared.waitToExist(timeout: Self.wait))
        XCTAssertFalse(clear.isEnabled, "Nothing is left to clear.")
        waitForDismissal(of: confirm)

        app.buttons["account.reading.settings"].tap()
        XCTAssertTrue(app.switches["reader.settings.keepScreenOn"].waitToExist(timeout: Self.wait),
                      "The reader's settings are the reader's own.")
        attachDesignScreenshot(app, named: "account-reader-settings")
        app.navigationBars["Reader settings"].buttons.first.tap()
        let back = app.navigationBars["Reading"].buttons.first
        XCTAssertTrue(waitUntil(back, isHittable: true))
        back.tap()

        let help = app.buttons["account.help"]
        XCTAssertTrue(waitUntil(help, isHittable: true))
        help.tap()
        XCTAssertTrue(app.buttons["account.help.contact"].waitToExist(timeout: Self.wait))
        XCTAssertTrue(app.buttons["account.help.problem"].exists)
        attachDesignScreenshot(app, named: "account-help")
        try auditAccessibility(of: app) { $0.isListRowMovedOffScreen }
        app.navigationBars["Help"].buttons.first.tap()

        let thanks = app.buttons["account.acknowledgements"]
        XCTAssertTrue(waitUntil(thanks, isHittable: true))
        thanks.tap()
        XCTAssertTrue(app.buttons["acknowledgements.OFL-1.1"].waitToExist(timeout: Self.wait),
                      "The typefaces' licenses are in the app.")
        attachDesignScreenshot(app, named: "acknowledgements")
        try auditAccessibility(of: app) { $0.isListRowMovedOffScreen }
    }
}
