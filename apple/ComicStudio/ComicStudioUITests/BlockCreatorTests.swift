import XCTest

/// Blocking a comic's creator (EXPERIENCE § 4.4) with invented comics and scripted answers: the question, both of the
/// creator's comics leave the shelves, Undo, and the way back in Account. And the menu of a cover, where it is asked.
final class BlockCreatorTests: XCTestCase {
    private static let wait: TimeInterval = 15
    private let market = "BlockedCreator001"
    private let rain = "BlockedCreator002"
    private let harbour = "OtherCreator00001"

    @MainActor
    func testABlockedCreatorsComicsLeaveAndComeBack() throws {
        continueAfterFailure = false
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try scenario(),
                                          AccountScenario.accountKey: "signedIn"])
        let library = app.tab("Library")
        XCTAssertTrue(library.waitToExist(timeout: Self.wait))
        library.tap()

        blockFromItsCover(in: app)
        let undo = app.buttons["blocked.undo"]
        XCTAssertTrue(undo.waitToExist(timeout: Self.wait), "Undo is offered where the comic was.")
        attachDesignScreenshot(app, named: "creator-blocked")
        for slug in [market, rain] { waitForDismissal(of: cover(slug, in: app)) }
        XCTAssertTrue(cover(harbour, in: app).waitToExist(timeout: Self.wait), "Somebody else's comic stays.")
        undo.tap()
        for slug in [market, rain] {
            XCTAssertTrue(cover(slug, in: app).waitToExist(timeout: Self.wait), "Undo brings both back.")
        }

        blockFromItsCover(in: app)
        waitForDismissal(of: cover(rain, in: app))
        // The account button stays in the bar, wherever the shelves are.
        let avatar = app.buttons.matching(identifier: "shell.account").first
        XCTAssertTrue(waitUntil(avatar, isHittable: true))
        avatar.tap()
        let row = app.buttons["account.blocked"]
        XCTAssertTrue(row.waitToExist(timeout: Self.wait))
        XCTAssertTrue(waitUntil(row, isHittable: true))
        row.tap()
        let unblock = app.buttons["blocked.unblock"]
        XCTAssertTrue(unblock.waitToExist(timeout: Self.wait))
        XCTAssertEqual(app.staticTexts["blocked.creator"].label, "The creator of Spice Market")
        attachDesignScreenshot(app, named: "blocked-creators")
        try auditAccessibility(of: app) { $0.isListRowMovedOffScreen }
        XCTAssertTrue(waitUntil(unblock, isHittable: true))
        unblock.tap()
        let empty = app.descendants(matching: .any).matching(identifier: "blocked.empty").first
        XCTAssertTrue(empty.waitToExist(timeout: Self.wait), "Nobody is blocked any more.")
        XCTAssertFalse(unblock.exists)
        attachDesignScreenshot(app, named: "blocked-creators-empty")
    }

    /// Reading comes first, then having the comic and handing it on. What is about not wanting to see it is one step
    /// further in.
    @MainActor
    func testACoversMenuComesInGroupsWithReportAndHideOneStepFurtherIn() throws {
        continueAfterFailure = false
        let app = launchApp(environment: ["COMIC_UI_TEST_SCENARIO": try scenario(),
                                          AccountScenario.accountKey: "signedIn"])
        let library = app.tab("Library")
        XCTAssertTrue(library.waitToExist(timeout: Self.wait))
        library.tap()
        let spice = cover(market, in: app)
        bringCoverIntoReach(spice, in: app)
        spice.press(forDuration: 1.2)
        let further = app.comicMenuItem("comic.reportOrHide", named: "Report or hide")
        XCTAssertTrue(waitUntil(further, isHittable: true))
        let read = app.buttons["Read"], keep = app.comicMenuItem("comic.offline", named: "Keep offline")
        XCTAssertTrue(read.exists)
        XCTAssertTrue(keep.exists)
        XCTAssertLessThan(read.frame.midY, keep.frame.midY, "Reading comes first.")
        XCTAssertLessThan(keep.frame.midY, further.frame.midY, "Report or hide comes last.")
        XCTAssertFalse(app.buttons["Copy link"].exists, "Share… can copy the link.")
        let report = app.comicMenuItem("comic.report", named: "Report this comic")
        XCTAssertFalse(report.exists, "It is one step further in.")
        attachDesignScreenshot(app, named: "cover-menu")

        let block = reportOrHideItem("comic.block", named: "Block this creator", in: app)
        let hide = app.comicMenuItem("comic.hide", named: "Hide this comic")
        XCTAssertTrue(report.exists)
        XCTAssertTrue(hide.exists)
        XCTAssertLessThan(report.frame.midY, hide.frame.midY)
        XCTAssertLessThan(hide.frame.midY, block.frame.midY)
        attachDesignScreenshot(app, named: "cover-menu-report-or-hide")
    }

    @MainActor
    private func cover(_ slug: String, in app: XCUIApplication) -> XCUIElement {
        app.buttons.matching(identifier: "library.comic." + slug).first
    }

    /// Opens the cover's menu with a long press, blocks the creator and says yes to the question.
    @MainActor
    private func blockFromItsCover(in app: XCUIApplication) {
        let spice = cover(market, in: app)
        bringCoverIntoReach(spice, in: app)
        spice.press(forDuration: 1.2)
        reportOrHideItem("comic.block", named: "Block this creator", in: app).tap()
        let question = app.alerts["Block this creator?"]
        XCTAssertTrue(question.waitToExist(timeout: Self.wait), "Blocking asks first.")
        XCTAssertTrue(question.staticTexts[
            "You won’t see comics from the creator of Spice Market again. They aren’t told."
        ].exists)
        question.buttons["Block"].tap()
        waitForDismissal(of: question)
    }

    /// The scripted catalog with three members' comics, two of them by one creator. The account's list is read when the
    /// Library opens, after every change, and when its page opens.
    private func scenario() throws -> String {
        let host = "bdjfmxfmhqhzvgrhbbzm.supabase.co"
        let rows = [(market, "Spice Market"), (rain, "Copper Rain"), (harbour, "Harbour Tale")].map { slug, title in
            ["name": title, "is_public": true, "is_forced_private": false, "content_rating": "PG", "studioVersion": 4,
             "shareSlug": slug, "shownStyle": "Woodcut"] as [String: Any]
        }
        let catalog = try JSONSerialization.jsonObject(with: Data(try libraryScenario().utf8)) as? [String: Any]
        let shelves = try XCTUnwrap(catalog?["routes"] as? [[String: Any]]).map { route -> [String: Any] in
            guard route["path"] as? String == "/rest/v1/projects" else { return route }
            return route.merging(["steps": [["status": 200, "body": rows] as [String: Any]]]) { $1 }
        }
        let nobody: [String: Any] = ["status": 200, "body": [Any]()]
        let creator: [String: Any] = ["status": 200, "body": [
            ["id": "b1", "title": "Spice Market", "slugs": [market, rain]] as [String: Any]
        ]]
        func function(_ name: String, _ steps: [[String: Any]]) -> [String: Any] {
            ["method": "POST", "host": host, "path": "/rest/v1/rpc/" + name, "steps": steps]
        }
        return try AccountScenario.json(shelves + [
            function("comic_block_creator", [["status": 204]]),
            function("comic_unblock_creator", [["status": 204]]),
            function("comic_blocked_creators", [nobody, creator, nobody, creator, creator, nobody])
        ])
    }
}
