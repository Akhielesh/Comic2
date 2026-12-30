import XCTest

/// The Library's Open shared link form (`library.toolbar.openShared`, ⌘⇧O): it says what a typed link opens and waits
/// to be asked, closes, opens again empty, has the system's Paste button, and the three tabs keep the Library as it
/// was. A link to a comic in the studio signs in first, and one to somebody else's comic says so. Everything is
/// scripted. That a pasted comic opens without another tap is checked by hand: the clipboard is the simulator's own.
final class SharedComicLinkTests: XCTestCase {
    @MainActor
    func testLibrarySharedLinkValidationDismissalAndTabNavigation() throws {
        continueAfterFailure = false
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try libraryScenario()])

        let libraryTab = app.tab("Library")
        XCTAssertTrue(libraryTab.waitToExist(timeout: 15))
        libraryTab.tap()

        let openLink = app.buttons["library.toolbar.openShared"]
        XCTAssertTrue(openLink.waitToExist(timeout: 15))
        openLink.tap()

        let fields = app.textFields.matching(identifier: "sharedLink.input")
        let field = fields.first
        XCTAssertTrue(field.waitToExist(timeout: 15))
        XCTAssertEqual(fields.count, 1)
        let preview = app.buttons["sharedLink.preview"]
        XCTAssertTrue(preview.exists)
        XCTAssertFalse(preview.isEnabled)
        // The system draws it, so it is looked for by its name. It is not tapped: the clipboard is the simulator's own,
        // and with nothing on it the button is dim.
        let paste = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Paste")).first
        XCTAssertTrue(paste.waitToExist(timeout: 15), "The form should have the system's Paste button.")
        attachDesignScreenshot(app, named: "shared-link-form")

        field.tapToType()
        field.typeText("not-a-comic")
        let validation = app.staticTexts["sharedLink.validation"]
        XCTAssertTrue(validation.waitToExist(timeout: 15))
        XCTAssertFalse(validation.label.isEmpty)
        XCTAssertFalse(preview.isEnabled)
        // Return sends the keyboard away and opens nothing.
        field.typeText("\n")
        try auditForm(of: app)

        app.buttons["sharedLink.close"].tap()
        waitForDismissal(of: field)
        XCTAssertTrue(openLink.isHittable)
        openLink.tap()
        XCTAssertTrue(field.waitToExist(timeout: 15))
        XCTAssertEqual(fields.count, 1)
        XCTAssertFalse(validation.exists)
        XCTAssertFalse(preview.isEnabled)
        // `ReaderSmokeTests` opens a typed comic.
        field.tapToType()
        field.typeText(SeriesScript.link("Ab3dEf6hIj9kLm2nP"))
        XCTAssertTrue(comesTrue(within: 15) { preview.isEnabled })
        XCTAssertEqual(preview.label, "Open comic")
        waitForDismissal(of: validation)
        XCTAssertTrue(field.exists, "A typed link waits for its button.")
        app.buttons["sharedLink.close"].tap()
        waitForDismissal(of: field)

        let myComicsTab = app.tab("My comics")
        myComicsTab.tap()
        XCTAssertTrue(isShown(myComicsTab))
        let searchTab = app.tab("Search")
        searchTab.tap()
        XCTAssertTrue(app.searchFields.first.waitToExist(timeout: 15), "The Search tab shows its field.")
        libraryTab.tap()
        XCTAssertTrue(openLink.waitToExist(timeout: 15))
        XCTAssertTrue(openLink.isHittable)
    }

    @MainActor
    func testAStudioLinkSignsInAndOpensThatComic() throws {
        continueAfterFailure = false
        let place = "/?view=studio&id=" + AccountScenario.marketID
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try AccountScenario.json([AccountScenario.signIn([AccountScenario.session()])]
                                                               + AccountScenario.comics
                                                               + AccountScenario.marketPages(Data())),
            AccountScenario.personCheckKey: "passes",
            "COMIC_UI_TEST_STUDIO_PAGE": Self.studio
        ])
        let field = openForm(in: app)
        field.tapToType()
        field.typeText("https://comics.dreamstreamstudio.ai" + place)
        let button = app.buttons["sharedLink.preview"]
        XCTAssertTrue(comesTrue(within: 15) { button.isEnabled })
        XCTAssertEqual(button.label, "Open in the studio")
        XCTAssertTrue(says("This link opens a comic in the studio.", in: app))
        attachDesignScreenshot(app, named: "shared-link-studio")

        // Return is Go.
        field.typeText("\n")
        let email = app.textFields["signIn.email"]
        XCTAssertTrue(email.waitToExist(timeout: 15), "The studio needs a sign-in.")
        XCTAssertEqual(app.staticTexts["signIn.reason"].label, "Sign in to open this comic.")
        attachDesignScreenshot(app, named: "sign-in-for-a-link")
        app.buttons["signIn.close"].tap()
        waitForDismissal(of: email)
        XCTAssertTrue(waitUntil(button, isHittable: true), "Without a sign-in the form is as it was.")
        XCTAssertEqual(button.label, "Open in the studio")
        try auditForm(of: app)

        button.tap()
        XCTAssertTrue(email.waitToExist(timeout: 15))
        email.tapToType()
        email.typeText("mira@example.com")
        let password = app.secureTextFields["signIn.password"]
        password.tapToType()
        password.typeText("mira's password\n")
        waitForDismissal(of: email)
        answerSavePassword(in: app)
        // The app's first web page: a busy Mac can take half a minute to start the process for one.
        XCTAssertTrue(app.webViews.staticTexts["The studio is at " + place].waitToExist(timeout: 90),
                      "Signed in, the studio opens at that comic.\n" + app.debugDescription)
        XCTAssertFalse(field.exists, "The studio has taken the place of the form.")
    }

    @MainActor
    func testTheFormSaysWhereOtherLinksLead() throws {
        continueAfterFailure = false
        // At the largest text and in the dark. The server knows nothing of the comic the last link names.
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try AccountScenario.json(AccountScenario.comics),
            AccountScenario.accountKey: "signedIn"
        ].inTheDark, arguments: UITestLaunch.largestTextArguments)
        let button = app.buttons["sharedLink.preview"]

        typeLink("example.com/a-page", in: app)
        XCTAssertTrue(says("That isn’t a DreamStream comic link. Copy it again from the comic’s Share button.",
                           in: app))
        XCTAssertFalse(button.isEnabled)
        let words = app.staticTexts["sharedLink.validation"]
        XCTAssertLessThanOrEqual(words.frame.maxX, app.frame.maxX, "The words stay inside the screen at AX5.")
        attachDesignScreenshot(app, named: "shared-link-wrong-ax5-dark")
        closeForm(in: app)

        typeLink("https://comics.dreamstreamstudio.ai/share/not-a-real-token", in: app)
        XCTAssertTrue(says("This is a read-only link. It opens in your browser.", in: app))
        XCTAssertEqual(button.label, "Open in browser", "Nothing else is offered for it.")
        XCTAssertTrue(button.isEnabled)
        attachDesignScreenshot(app, named: "shared-link-read-only-ax5-dark")
        closeForm(in: app)

        typeLink("https://comics.dreamstreamstudio.ai/?view=studio&id=dddddddd-eeee-4fff-8aaa-bbbbbbbbbbbb", in: app)
        XCTAssertTrue(says("This link opens a comic in the studio.", in: app))
        attachDesignScreenshot(app, named: "shared-link-studio-ax5-dark")
        // With words this large the button lies under the keyboard, whose Go does the same.
        app.textFields["sharedLink.input"].typeText("\n")
        let library = app.buttons["studioLink.library"]
        XCTAssertTrue(library.waitToExist(timeout: 15), "It is not in this account, and that is said.")
        XCTAssertTrue(app.staticTexts["This comic isn’t in your account."].exists)
        attachDesignScreenshot(app, named: "studio-link-not-in-account-ax5-dark")
        scroll(app, to: library)
        library.tap()
        waitForDismissal(of: library)
        waitForDismissal(of: app.textFields["sharedLink.input"])
        XCTAssertTrue(isShown(app.tab("Library")))
        XCTAssertFalse(app.buttons["workspace.close"].exists, "The studio never opened.")
    }

    /// The studio's page, which says where it is.
    private static let studio = """
    <!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><title>Studio</title></head>
    <body><h1>Studio</h1><p id="place"></p><script>
    document.getElementById('place').textContent = 'The studio is at ' + location.pathname + location.search;
    </script></body></html>
    """

    /// Opens the form from the Library, and gives its field.
    @MainActor
    private func openForm(in app: XCUIApplication) -> XCUIElement {
        let library = app.tab("Library")
        XCTAssertTrue(library.waitToExist(timeout: 15))
        library.tap()
        let openLink = app.buttons["library.toolbar.openShared"]
        XCTAssertTrue(waitUntil(openLink, isHittable: true))
        openLink.tap()
        let field = app.textFields["sharedLink.input"]
        XCTAssertTrue(field.waitToExist(timeout: 15))
        return field
    }

    /// Opens the form, which is empty each time, and types into it.
    @MainActor
    private func typeLink(_ link: String, in app: XCUIApplication) {
        let field = openForm(in: app)
        field.tapToType()
        field.typeText(link)
    }

    @MainActor
    private func closeForm(in app: XCUIApplication) {
        let close = app.buttons["sharedLink.close"]
        close.tap()
        waitForDismissal(of: close)
    }

    /// Whether the form says so. At the largest text size the words can start under the keyboard, where a list has no
    /// rows yet.
    @MainActor
    private func says(_ sentence: String, in app: XCUIApplication) -> Bool {
        let words = app.staticTexts["sharedLink.validation"]
        for _ in 0..<3 where !words.waitToExist(timeout: 5) { app.swipeUp(velocity: .slow) }
        return comesTrue(within: 15) { words.exists && words.label == sentence }
    }

    /// The audit of the form, without what is the system's or a field's own: the Paste button, the keyboard and the
    /// rows that larger text moves under it, a long link on its field's one line, and a button that waits for a link.
    @MainActor
    private func auditForm(of app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) throws {
        let keyboard = app.keyboards.first
        let keys = keyboard.exists ? keyboard.frame : .null
        let paste = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Paste")).first
        let pastes = paste.exists ? paste.frame : .null
        try auditAccessibility(of: app, file: file, line: line) { issue in
            let readsPixels = issue.auditType == .contrast || issue.auditType == .elementDetection
            guard let element = issue.element else { return readsPixels && !keys.isNull }
            return issue.isListRowMovedOffScreen || !element.isEnabled
                || keys.intersects(element.frame) || pastes.contains(element.frame)
                || (issue.auditType == .textClipped && element.elementType == .textField)
        }
    }
}
