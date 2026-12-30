import XCTest

/// What the person has just published stands in the Library when they get there (EXPERIENCE § 7.2), with an invented
/// person and nothing pulled. My comics is read twice, and only the second list, back from the studio, has a public
/// link. The page of comics the Library reads never has the new one, as with a comic begun long ago, so it can only
/// come by its own address, with the one read after publishing.
final class LibraryFreshTests: XCTestCase {
    private let published = "NightMarketNew001"
    private let other = "HarbourTale000001"

    @MainActor
    func testAComicJustPublishedIsInTheLibrary() throws {
        continueAfterFailure = false
        let app = launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try scenario(), AccountScenario.accountKey: "signedIn",
            "COMIC_UI_TEST_ON_DEVICE": "[]", "COMIC_UI_TEST_STUDIO_PAGE": RunScript.quietPage
        ])
        let harbour = app.libraryCover(other), market = app.libraryCover(published)
        XCTAssertTrue(harbour.waitToExist(timeout: 30), "The Library has been read once.")
        XCTAssertFalse(market.exists)

        let myComics = app.tab("My comics")
        XCTAssertTrue(myComics.waitToExist(timeout: 15))
        show(myComics)
        let card = app.myComic(AccountScenario.marketID)
        XCTAssertTrue(card.waitToExist(timeout: 15))
        // The list that an earlier test left on the device may show first.
        XCTAssertTrue(comesTrue(within: 15) { card.label == "Night Market. Open to see." },
                      "It has no link yet: \(card.label)")
        XCTAssertTrue(waitUntil(card, isHittable: true))
        card.tap()
        closeStudio(app)
        XCTAssertTrue(waitUntil(card, isHittable: true))
        XCTAssertTrue(comesTrue(within: 30) { card.label == "Night Market. Published." },
                      "Back from the studio the list is read again: \(card.label)")

        show(app.tab("Library"))
        XCTAssertTrue(market.waitToExist(timeout: 30), "The Library looked for it by itself.")
        bringCoverIntoReach(market, in: app)
        XCTAssertTrue(app.staticTexts["New comics"].exists)
        XCTAssertEqual(market.frame.minY, harbour.frame.minY, accuracy: 2, "The two stand on one shelf.")
        XCTAssertLessThan(market.frame.minX, harbour.frame.minX, "The newest comes first.")
        attachDesignScreenshot(app, named: "library-just-published")
    }

    /// The scripted Originals, one comic of somebody else's, and Night Market, which is private in the first list. The
    /// first route that fits a request answers it, so the one for the Library's page comes last.
    private func scenario() throws -> String {
        let table = "/rest/v1/projects"
        let catalog = try JSONSerialization.jsonObject(with: Data(try libraryScenario().utf8)) as? [String: Any]
        let originals = try XCTUnwrap(catalog?["routes"] as? [[String: Any]]).filter { $0["path"] as? String != table }
        let mine: [String: Any] = ["id": AccountScenario.marketID, "name": "Night Market", "is_public": false,
                                   "updated_at": "2026-12-19T09:41:07+00:00"]
        let listed = mine.merging(["is_public": true, "slug": published]) { $1 }
        func members(_ rows: [[String: Any]], query: String) -> [String: Any] {
            AccountScenario.table("projects", rows: rows).merging(["query": query]) { $1 }
        }
        return try AccountScenario.json(originals + [
            AccountScenario.ownTable("projects", steps: [
                ["status": 200, "body": [mine]], ["status": 200, "body": [listed]]
            ]),
            AccountScenario.table("comic_docs", rows: []),
            members([], query: "setKind=not.is.null"),
            members([card(published, "Night Market", daysOld: 0)], query: "shareSlug=in.("),
            AccountScenario.table("projects", rows: [card(other, "Harbour Tale", daysOld: 2)])
        ])
    }

    /// What the public catalog says of a comic that came out so many days ago.
    private func card(_ slug: String, _ name: String, daysOld: Double) -> [String: Any] {
        let day = Date(timeIntervalSinceNow: -60 - daysOld * 86_400)
        return ["name": name, "is_public": true, "is_forced_private": false, "content_rating": "PG", "studioVersion": 4,
                "shareSlug": slug, "studioPages": 12, "cameOut": Int(day.timeIntervalSince1970 * 1_000)]
    }
}
