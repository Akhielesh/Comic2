import XCTest

/// Comics kept on this device (R70, bug 10): a draft an earlier build left behind opens at its saved place, and Remove
/// from this iPhone deletes it, after a confirmation, for good. The shelf comes from COMIC_UI_TEST_ON_DEVICE (Debug
/// simulator builds only), which keeps its own folder, so the simulator's real drafts are never read or changed.
final class OnDeviceTests: XCTestCase {
    @MainActor
    func testADraftOpensAtItsSavedPlaceAndRemoveDeletesIt() throws {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .portrait
        // Fresh ids each run: saved places live in UserDefaults under the comic's id.
        let draft = UUID().uuidString, kept = UUID().uuidString
        let app = XCUIApplication()
        // The record says the first page; the saved place, kept where the app has always kept it (the comic's
        // UserDefaults key), says the third. Only reading that key opens the draft on page 3.
        app.launchEnvironment["COMIC_UI_TEST_ON_DEVICE"] = try records([
            record(id: draft, title: "Harbor Proof", captions: ["The lamp is lit.", "The boat leaves.", "The harbor sleeps."],
                   savedPage: 2, savedAt: 200),
            record(id: kept, title: "Kept Draft", captions: ["Still here."], savedAt: 100)
        ])
        app.launch()

        // The draft opens at its saved place: the third of three pages.
        let draftCover = app.onDeviceItem(draft)
        app.openOnDeviceShelf(showing: draftCover)
        draftCover.tap()
        XCTAssertTrue(app.buttons["Page 3 of 3"].waitForExistence(timeout: 5), "The draft must open at its saved page.")
        XCTAssertTrue(caption("The harbor sleeps.", in: app).waitForExistence(timeout: 5))
        XCTAssertFalse(caption("The lamp is lit.", in: app).exists, "Only the saved page is shown.")

        // Remove from this iPhone asks first, then deletes the draft and nothing else.
        app.terminate()
        app.launchEnvironment["COMIC_UI_TEST_ON_DEVICE"] = "keep"
        app.launch()
        app.openOnDeviceShelf(showing: draftCover)
        draftCover.press(forDuration: 1.2)
        let remove = app.buttons["Remove from this iPhone"]
        XCTAssertTrue(remove.waitForExistence(timeout: 5), "A long press offers Remove from this iPhone.")
        remove.tap()
        let confirm = app.buttons["Remove"]
        XCTAssertTrue(confirm.waitForExistence(timeout: 5), "Removing asks for a confirmation first.")
        confirm.tap()
        wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: draftCover)],
             timeout: 5)
        XCTAssertTrue(app.onDeviceItem(kept).exists, "Only the removed draft leaves the shelf.")

        // It stays removed after a relaunch.
        app.terminate()
        app.launch()
        app.openOnDeviceShelf(showing: app.onDeviceItem(kept))
        XCTAssertFalse(app.onDeviceItem(draft).exists, "A removed draft must not come back.")
    }

    private func caption(_ text: String, in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
    }

    /// A draft record as earlier builds wrote it (`Comic`'s Codable form; dates are seconds since 2001). The record
    /// always says the first page; `savedPage` is the saved place, which the fixture keeps in UserDefaults.
    private func record(id: String, title: String, captions: [String], savedPage: Int? = nil,
                        savedAt: Double) -> [String: Any] {
        let pages = captions.enumerated().map { (index, caption) -> [String: Any] in
            let panel: [String: Any] = ["id": UUID().uuidString, "caption": caption, "artwork": index % 4]
            return ["id": UUID().uuidString, "panels": [panel]]
        }
        var record: [String: Any] = ["id": id, "title": title, "author": "On-device test", "pages": pages,
                                     "palette": 0, "lastReadPage": 0, "updatedAt": savedAt]
        if let savedPage { record["savedPage"] = savedPage }
        return record
    }

    private func records(_ list: [[String: Any]]) throws -> String {
        String(decoding: try JSONSerialization.data(withJSONObject: list), as: UTF8.self)
    }
}
