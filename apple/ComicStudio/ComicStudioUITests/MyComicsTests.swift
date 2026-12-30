import XCTest

/// My comics while signed in (EXPERIENCE § 2.2, § 4.6.19), with an invented person and a scripted list: what needs them
/// comes first and is counted on the tab, a card opens the studio, "…" opens what a long press opens, Read opens what is
/// there to read, a published comic is offered to be kept offline, one is deleted after a question, without a connection
/// a tap keeps the list and New comic keeps the story, and a list that is slow or cannot be read says so.
final class MyComicsTests: XCTestCase {
    @MainActor
    func testTheListShowsWhatNeedsThePersonFirst() throws {
        continueAfterFailure = false
        let app = launchSignedIn(try AccountScenario.json(AccountScenario.comics))
        let market = app.myComic(AccountScenario.marketID)
        let lighthouse = app.myComic(AccountScenario.lighthouseID)
        XCTAssertTrue(market.waitToExist(timeout: 15))
        XCTAssertTrue(lighthouse.exists)
        XCTAssertEqual(market.label, "Night Market. Needs you. Drawing, 2 of 4 pages drawn.")
        XCTAssertEqual(lighthouse.label, "The Lighthouse Garden. Published.")
        XCTAssertLessThan(market.frame.minY, lighthouse.frame.minY, "What needs the person comes first.")
        let next = app.myComicNextStep(AccountScenario.marketID)
        XCTAssertEqual(next.label, "Next: review the estimate", "The card says what it needs.")
        XCTAssertFalse(app.myComicNextStep(AccountScenario.lighthouseID).exists, "Nothing is known to come next.")
        XCTAssertEqual(app.myComicRead(AccountScenario.marketID).label, "Read Night Market", "Two pages are drawn.")
        XCTAssertTrue(app.myComicRead(AccountScenario.lighthouseID).exists, "A published comic can be read.")
        XCTAssertFalse(app.buttons["myComics.filter"].exists, "Two comics need no filter.")
        XCTAssertFalse(app.buttons["myComics.signIn"].exists)
        XCTAssertEqual(app.buttons.matching(identifier: "shell.account").first.value as? String, "Mira Vale")
        attachDesignScreenshot(app, named: "my-comics-signed-in")
        // As on the Library's shelves, the audit's own Dynamic Type check names a different line each run ("partially
        // unsupported") with no fixed size behind it; the growth is checked at the largest size below.
        // Text detection and contrast also read the title lettered on a cover without a picture, and name no element for
        // it; the card's label says it.
        try auditAccessibility(of: app) { issue in
            issue.auditType == .dynamicType
                || (issue.element == nil && (issue.auditType == .elementDetection || issue.auditType == .contrast))
        }

        market.tap()
        let close = app.buttons["workspace.close"]
        XCTAssertTrue(close.waitToExist(timeout: 15), "A card opens the studio.")
        close.tap()
        waitForDismissal(of: close)
        XCTAssertTrue(waitUntil(next, isHittable: true))

        next.tap()
        XCTAssertTrue(close.waitToExist(timeout: 15), "The next step opens the studio too.")
        close.tap()
        waitForDismissal(of: close)
        XCTAssertTrue(waitUntil(market, isHittable: true))

        lighthouse.tap()
        XCTAssertTrue(close.waitToExist(timeout: 15), "Another comic opens after the first.")
        // The first comic's page is hidden while the second loads, and the studio is there again once it has.
        XCTAssertTrue(app.webViews.staticTexts["The studio is open."].waitToExist(timeout: 15))
        close.tap()
        waitForDismissal(of: close)
        XCTAssertTrue(waitUntil(market, isHittable: true))
    }

    @MainActor
    func testTheListAtTheLargestTextSize() throws {
        continueAfterFailure = false
        let app = launchSignedIn(try AccountScenario.json(AccountScenario.comics),
                                 arguments: UITestLaunch.largestTextArguments)
        let market = app.myComic(AccountScenario.marketID)
        XCTAssertTrue(market.waitToExist(timeout: 15))
        XCTAssertGreaterThan(market.frame.height, 300, "The card's words grow, with the cover under them.")
        XCTAssertGreaterThanOrEqual(market.frame.minX, 0)
        XCTAssertLessThanOrEqual(market.frame.maxX, app.frame.maxX, "The card stays inside the screen at AX5.")
        let next = app.myComicNextStep(AccountScenario.marketID)
        XCTAssertGreaterThanOrEqual(next.frame.minY, market.frame.maxY - 1, "The next step stands under the card’s words.")
        XCTAssertLessThanOrEqual(next.frame.maxX, app.frame.maxX, "The next step stays inside the screen at AX5.")
        XCTAssertGreaterThanOrEqual(app.myComicRead(AccountScenario.marketID).frame.minY, next.frame.maxY - 1,
                                    "Read stands under the next step.")
        attachDesignScreenshot(app, named: "my-comics-signed-in-ax5")
    }

    /// "…" on a private and on a published card. The audit of the first test reads the same screen, with "…" and Share in it.
    @MainActor
    func testMoreOpensTheMenuOfALongPress() throws {
        continueAfterFailure = false
        let app = launchSignedIn(try AccountScenario.json(AccountScenario.comics))
        let open = app.buttons["Open"], close = app.buttons["workspace.close"]
        let market = app.myComic(AccountScenario.marketID), lighthouse = app.myComic(AccountScenario.lighthouseID)
        let marketMore = more(AccountScenario.marketID, in: app)
        XCTAssertTrue(waitUntil(marketMore, isHittable: true))
        XCTAssertEqual(marketMore.label, "More for Night Market")
        XCTAssertGreaterThanOrEqual(min(marketMore.frame.width, marketMore.frame.height), 44)
        XCTAssertGreaterThan(marketMore.frame.minX, market.frame.midX, "It is in the card's corner.")
        XCTAssertLessThanOrEqual(marketMore.frame.maxX, market.frame.maxX + 1)

        marketMore.tap()
        XCTAssertTrue(open.waitToExist(timeout: 15), "A tap on “…” opens the menu.")
        XCTAssertFalse(close.exists, "And not the comic under it.")
        let ofPrivate = menuTitles(in: app)
        XCTAssertTrue(ofPrivate.contains("Delete…"), "\(ofPrivate)")
        XCTAssertFalse(ofPrivate.contains("Keep offline"), "Only what everybody can find is kept offline.")
        attachDesignScreenshot(app, named: "my-comics-more")
        tapBeside(app)
        waitForDismissal(of: open)
        XCTAssertTrue(waitUntil(market, isHittable: true))
        market.press(forDuration: 1.2)
        XCTAssertTrue(open.waitToExist(timeout: 15))
        XCTAssertEqual(menuTitles(in: app), ofPrivate, "A long press opens the same menu.")
        tapBeside(app)
        waitForDismissal(of: open)

        XCTAssertEqual(app.buttons["myComics.share.\(AccountScenario.lighthouseID)"].label, "Share The Lighthouse Garden")
        XCTAssertFalse(app.buttons["myComics.share.\(AccountScenario.marketID)"].exists, "It has no link to share.")
        let lighthouseMore = more(AccountScenario.lighthouseID, in: app)
        XCTAssertTrue(waitUntil(lighthouseMore, isHittable: true))
        lighthouseMore.tap()
        XCTAssertTrue(open.waitToExist(timeout: 15))
        let ofPublished = menuTitles(in: app)
        for title in ["Read", "Keep offline", "Copy link", "Delete…"] {
            XCTAssertTrue(ofPublished.contains(title), "\(title) is not in \(ofPublished)")
        }
        tapBeside(app)
        waitForDismissal(of: open)
        XCTAssertTrue(waitUntil(lighthouse, isHittable: true))
        lighthouse.press(forDuration: 1.2)
        XCTAssertTrue(open.waitToExist(timeout: 15))
        XCTAssertEqual(menuTitles(in: app), ofPublished, "Here too.")
        XCTAssertFalse(close.exists)
    }

    /// The first launch keeps the list, and the second one is without a connection. The words come in the capsule at the
    /// bottom, which is spoken and stands in no accessibility tree: the test sees its ink on the screen.
    @MainActor
    func testWithoutAConnectionATapKeepsTheList() throws {
        continueAfterFailure = false
        var app = launchSignedIn(try AccountScenario.json(AccountScenario.comics))
        XCTAssertTrue(app.myComic(AccountScenario.marketID).waitToExist(timeout: 15))
        app = launchSignedIn(try AccountScenario.json([]), environment: ["COMIC_UI_TEST_NO_NETWORK": "1"])
        let market = app.myComic(AccountScenario.marketID), close = app.buttons["workspace.close"]
        XCTAssertTrue(waitUntil(market, isHittable: true), "The list is there as it was.\n" + app.debugDescription)
        XCTAssertFalse(app.myComicNextStep(AccountScenario.marketID).isEnabled, "The studio needs a connection.")

        let isInk = { (red: UInt8, green: UInt8, blue: UInt8) in red < 80 && green < 80 && blue < 80 }
        let before = share(of: app, where: isInk)
        // The capsule is more than one and a half hundredths of the screen and stays two seconds, which one look on a busy
        // Mac can miss.
        let isSaid = comesTrue(within: 60) {
            market.tap()
            return self.share(of: app, where: isInk) > before + 0.008
        }
        attachDesignScreenshot(app, named: "my-comics-needs-connection")
        XCTAssertTrue(isSaid, "A tap says what the comic needs.")
        XCTAssertFalse(close.exists, "The studio would only be empty.")
        XCTAssertTrue(waitUntil(market, isHittable: true), "The list stays.")

        more(AccountScenario.marketID, in: app).tap()
        let open = menuRow("Open", saying: "Needs a connection", in: app)
        XCTAssertTrue(open.waitToExist(timeout: 15), "Open keeps its place.\n" + app.debugDescription)
        XCTAssertFalse(open.isEnabled, "And cannot be chosen.")
        attachDesignScreenshot(app, named: "my-comics-more-offline")
        tapBeside(app)
        waitForDismissal(of: open)

        app.buttons["myComics.newComic"].tap()
        let line = app.staticTexts["newComic.line"]
        XCTAssertTrue(line.waitToExist(timeout: 15), "A story can still be written.")
        XCTAssertEqual(line.label, "You’re offline. Your story stays here until you’re back.")
        XCTAssertFalse(app.buttons["newComic.continue"].isEnabled)
        XCTAssertFalse(app.buttons["newComic.openStudio"].isEnabled, "This way needs a connection too.")
        attachDesignScreenshot(app, named: "new-comic-offline")
    }

    /// Read on the card: a published comic in the reader, and one of their own in the studio while the server does not
    /// have the way to read it in the app yet. `OwnReaderTests` reads one here. Only the published one can be kept
    /// offline.
    @MainActor
    func testReadOpensTheStudioOrTheReader() throws {
        continueAfterFailure = false
        let bundle = Bundle(for: MyComicsTests.self)
        let book = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "json"))
        let page = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "webp"))
        let olderServer = AccountScenario.marketReading(["status": 404, "text": "Not Found"])
        let app = launchSignedIn(try AccountScenario.json(AccountScenario.comics + [olderServer]), environment: [
            // The answer to a comic's link names that comic.
            "COMIC_UI_TEST_PUBLICATION": try String(contentsOf: book, encoding: .utf8)
                .replacingOccurrences(of: "DSOriginalBird001", with: AccountScenario.lighthouseSlug),
            "COMIC_UI_TEST_ARTWORK": try Data(contentsOf: page).base64EncodedString()
        ])
        let market = app.myComicRead(AccountScenario.marketID)
        XCTAssertTrue(market.waitToExist(timeout: 15))
        let keep = app.comicMenuItem("comic.offline", named: "Keep offline")
        let open = app.buttons["Open"]
        let privateCard = app.myComic(AccountScenario.marketID)
        XCTAssertTrue(waitUntil(privateCard, isHittable: true))
        privateCard.press(forDuration: 1.2)
        XCTAssertTrue(open.waitToExist(timeout: 15), "A long press opens the menu.")
        XCTAssertFalse(keep.exists, "Only what everybody can find is kept offline.")
        tapBeside(app)
        waitForDismissal(of: open)

        let card = app.myComic(AccountScenario.lighthouseID)
        XCTAssertTrue(waitUntil(card, isHittable: true))
        card.press(forDuration: 1.2)
        XCTAssertTrue(keep.waitToExist(timeout: 15), "A published comic can be kept offline.")
        XCTAssertLessThan(open.frame.midY, keep.frame.midY)
        XCTAssertLessThan(keep.frame.midY, app.buttons["Copy link"].frame.midY, "It comes before sharing.")
        attachDesignScreenshot(app, named: "my-comics-menu")
        keep.tap()
        let question = app.alerts.first
        XCTAssertTrue(question.waitToExist(timeout: 30), "It asks first, as in the Library.")
        XCTAssertTrue(question.buttons["Keep offline"].exists)
        attachDesignScreenshot(app, named: "my-comics-keep-offline")
        question.buttons["Cancel"].tap()
        waitForDismissal(of: question)

        XCTAssertTrue(waitUntil(market, isHittable: true))
        market.tap()
        let close = app.buttons["workspace.close"]
        XCTAssertTrue(close.waitToExist(timeout: 30), "The studio reads it when the app cannot.")
        close.tap()
        waitForDismissal(of: close)

        let lighthouse = app.myComicRead(AccountScenario.lighthouseID)
        XCTAssertTrue(waitUntil(lighthouse, isHittable: true))
        lighthouse.tap()
        assertReaderTitle("The Weaver and the Seventh Parrot", in: app, timeout: 30)
    }

    @MainActor
    func testTheTabCountsWhatWaitsAndASlowListSaysSo() throws {
        continueAfterFailure = false
        let rows: [[String: Any]] = [
            ["id": AccountScenario.lighthouseID, "name": "The Lighthouse Garden", "is_public": true,
             "updated_at": "2026-12-20T09:41:07+00:00"],
            ["id": AccountScenario.marketID, "name": "Night Market", "updated_at": "2026-12-19T09:41:07+00:00"]
        ]
        let market = waiting(AccountScenario.marketID, for: "approval")
        let app = launchSignedIn(try AccountScenario.json([
            AccountScenario.ownTable("projects", steps: [
                ["status": 200, "body": rows], ["delayMs": 30_000, "status": 200, "body": rows]
            ]),
            AccountScenario.ownTable("comic_docs", steps: [
                ["status": 200, "body": [market, waiting(AccountScenario.lighthouseID, for: "render_failed")]],
                ["status": 200, "body": [market]]
            ])
        ]))
        let tab = app.tab("My comics")
        XCTAssertTrue(app.myComic(AccountScenario.marketID).waitToExist(timeout: 15))
        XCTAssertTrue(comesTrue(within: 15) { self.words(of: tab).contains("2") }, "Two comics wait: " + words(of: tab))
        XCTAssertFalse(app.staticTexts["myComics.reconnecting"].exists)

        // Back from the studio the list is read again, and this time the answer is slow: slower than two looks at the
        // screen on a busy Mac, or the line would come and go between them.
        app.myComic(AccountScenario.marketID).tap()
        let close = app.buttons["workspace.close"]
        XCTAssertTrue(close.waitToExist(timeout: 15))
        close.tap()
        let line = app.staticTexts["myComics.reconnecting"]
        XCTAssertTrue(line.waitToExist(timeout: 20), "A read that takes a while says so.")
        XCTAssertTrue(app.myComic(AccountScenario.lighthouseID).exists, "What was there stays.")
        waitForDismissal(of: line, timeout: 60)
        XCTAssertTrue(comesTrue(within: 15) { self.words(of: tab).contains("1") }, "One is seen to: " + words(of: tab))
    }

    @MainActor
    func testAComicIsDeletedAfterAQuestion() throws {
        continueAfterFailure = false
        let harbourID = "cccccccc-dddd-4eee-8fff-aaaaaaaaaaaa"
        let app = launchSignedIn(try AccountScenario.json([
            AccountScenario.table("projects", rows: [
                ["id": harbourID, "name": "Harbour Stories", "updated_at": "2026-12-20T09:41:07+00:00"],
                ["id": AccountScenario.marketID, "name": "Night Market", "updated_at": "2026-12-19T09:41:07+00:00"]
            ]),
            AccountScenario.table("comic_docs", rows: [
                ["project_id": harbourID,
                 "listing": ["activity": ["v": 1, "set": ["kind": "series", "count": 3] as [String: Any]] as [String: Any]]]
            ]),
            AccountScenario.table("projects", method: "DELETE", steps: [
                ["status": 500, "body": [String: Any]()],
                ["status": 200, "body": [["id": AccountScenario.marketID]]]
            ])
        ]))
        let harbour = app.myComic(harbourID)
        XCTAssertTrue(waitUntil(harbour, isHittable: true))
        harbour.press(forDuration: 1.2)
        let open = app.buttons["Open"]
        XCTAssertTrue(open.waitToExist(timeout: 15), "A long press opens the menu.")
        let delete = menuRow("Delete…", saying: "Delete it in the studio", in: app)
        XCTAssertTrue(delete.exists, "Delete keeps its place.\n" + app.debugDescription)
        XCTAssertFalse(delete.isEnabled, "A series is deleted in the studio, which sees to its issues.")
        attachDesignScreenshot(app, named: "my-comics-delete-off")
        tapBeside(app)
        waitForDismissal(of: open)

        let market = app.myComic(AccountScenario.marketID)
        let yes = askToDelete(market, in: app)
        XCTAssertTrue(app.staticTexts["Delete “Night Market”?"].exists)
        XCTAssertTrue(app.staticTexts["This can’t be undone."].exists)
        attachDesignScreenshot(app, named: "my-comics-delete")
        // As a popover the question has no Cancel: a tap beside it says no.
        let cancel = app.buttons["Cancel"]
        if cancel.exists { cancel.tap() } else { tapBeside(app) }
        waitForDismissal(of: yes)
        XCTAssertTrue(waitUntil(market, isHittable: true), "Nothing has happened to it.")

        askToDelete(market, in: app).tap()
        let alert = app.alerts.first
        XCTAssertTrue(alert.waitToExist(timeout: 15), "The server refused, and that is said.")
        XCTAssertTrue(alert.staticTexts["Couldn’t delete that comic."].exists)
        alert.buttons["OK"].tap()
        waitForDismissal(of: alert)
        XCTAssertTrue(waitUntil(market, isHittable: true), "The comic is still here.")

        askToDelete(market, in: app).tap()
        waitForDismissal(of: market)
        XCTAssertTrue(harbour.exists, "Only the deleted comic is gone.")
        XCTAssertFalse(alert.exists)
    }

    /// Opens the question from the comic's menu. The answer is its button that deletes.
    @MainActor
    private func askToDelete(_ comic: XCUIElement, in app: XCUIApplication) -> XCUIElement {
        comic.press(forDuration: 1.2)
        let delete = app.comicMenuItem("myComics.delete", named: "Delete…")
        XCTAssertTrue(delete.waitToExist(timeout: 15), "The menu offers Delete.")
        delete.tap()
        let yes = app.buttons["Delete comic"]
        XCTAssertTrue(yes.waitToExist(timeout: 15), "Delete asks first.")
        return yes
    }

    @MainActor
    private func more(_ id: String, in app: XCUIApplication) -> XCUIElement { app.buttons["myComics.more.\(id)"] }

    /// Which of the menu's rows are there. The card's own buttons have longer names.
    @MainActor
    private func menuTitles(in app: XCUIApplication) -> [String] {
        ["Read", "Open", "Keep offline", "Share link", "Copy link", "Share…", "Delete…"].filter { app.buttons[$0].exists }
    }

    /// A row that is off, with the reason under its title. Some systems read both as the row's name: there it has to be
    /// this reason. The others give a test only the title.
    @MainActor
    private func menuRow(_ title: String, saying reason: String, in app: XCUIApplication) -> XCUIElement {
        app.buttons.matching(NSPredicate(
            format: "label == %@ OR (label BEGINSWITH %@ AND label CONTAINS %@)", title, title, reason
        )).first
    }

    /// The bar at the top, between its buttons: a tap there closes a menu or a popover and does nothing else.
    @MainActor
    private func tapBeside(_ app: XCUIApplication) {
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.4, dy: 0.08)).tap()
    }

    private func waiting(_ id: String, for attention: String) -> [String: Any] {
        ["project_id": id, "listing": ["activity": ["v": 1, "attention": attention] as [String: Any]]]
    }

    /// A tab with a number says it as its value.
    @MainActor
    private func words(of tab: XCUIElement) -> String { tab.label + " " + (tab.value as? String ?? "") }

    @MainActor
    func testAListThatCannotBeReadSaysSo() throws {
        continueAfterFailure = false
        let app = launchSignedIn(try AccountScenario.json([AccountScenario.table("projects", status: 400)]))
        XCTAssertTrue(app.staticTexts["myComics.failed"].waitToExist(timeout: 15))
        XCTAssertTrue(app.buttons["myComics.retry"].exists)
        XCTAssertFalse(app.staticTexts["myComics.empty"].exists, "A failed read never looks like having no comics.")
    }

    @MainActor
    private func launchSignedIn(_ scenario: String, environment: [String: String] = [:],
                                arguments: [String] = []) -> XCUIApplication {
        // Nothing kept on the device: the lettering on a draft's cover would lie half under the tab bar's glass, where
        // the audit reads the glass. OnDeviceTests audits that shelf.
        let signedIn = ["COMIC_UI_TEST_SCENARIO": scenario, AccountScenario.accountKey: "signedIn",
                        "COMIC_UI_TEST_ON_DEVICE": "[]"]
        let app = launchApp(environment: signedIn.merging(environment) { _, new in new }, arguments: arguments)
        let myComics = app.tab("My comics")
        XCTAssertTrue(myComics.waitToExist(timeout: 15))
        show(myComics)
        return app
    }
}
