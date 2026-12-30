import XCTest

/// Blocking a comic's creator (EXPERIENCE § 4.4) with invented comics and scripted answers: the question, both of the
/// creator's comics leave the shelves, Undo, and the way back in Account.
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
        // The account button is at the top of the Library, and counts as hittable under the clock too. Short drags that
        // come to rest: a swipe past the top would read the blocked list once more, and take the next answer.
        let avatar = app.buttons.matching(identifier: "shell.account").first
        for _ in 0..<16 {
            if avatar.exists, avatar.frame.minY >= app.frame.minY + 60 { break }
            let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
            start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: 120)),
                        withVelocity: .slow, thenHoldForDuration: 0.2)
        }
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
        let block = app.comicMenuItem("comic.block", named: "Block this creator")
        XCTAssertTrue(block.waitToExist(timeout: Self.wait))
        block.tap()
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
