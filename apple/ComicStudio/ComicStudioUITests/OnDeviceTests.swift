import XCTest

/// Comics kept on this device (R70, R97, bug 10): a draft an earlier build left behind opens at its saved place, and
/// Remove from this iPhone deletes it, after a confirmation, for good; every state on the way passes the accessibility
/// audit, and at the largest text size the shelf is one column with Remove still in reach. The shelf comes from
/// COMIC_UI_TEST_ON_DEVICE (Debug simulator builds only), which keeps its own folder, so the simulator's real drafts
/// are never read or changed.
final class OnDeviceTests: XCTestCase {
    @MainActor
    func testADraftOpensAtItsSavedPlaceAndRemoveDeletesIt() throws {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .portrait
        // Fresh ids each run: saved places live in UserDefaults under the comic's id.
        let draft = UUID().uuidString, kept = UUID().uuidString
        let app = XCUIApplication()
        // The shelf is reached through the tabs, whose Library would otherwise ask production for its comics.
        app.launchEnvironment["COMIC_UI_TEST_SCENARIO"] = UITestLaunch.offlineScenario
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
        try app.auditOnDeviceScreen()
        draftCover.tap()
        XCTAssertTrue(app.buttons["Page 3 of 3"].waitForExistence(timeout: 5), "The draft must open at its saved page.")
        XCTAssertTrue(caption("The harbor sleeps.", in: app).waitForExistence(timeout: 5))
        XCTAssertFalse(caption("The lamp is lit.", in: app).exists, "Only the saved page is shown.")
        try app.auditOnDeviceScreen()

        // Remove from this iPhone asks first, then deletes the draft and nothing else.
        app.terminate()
        app.launchEnvironment["COMIC_UI_TEST_ON_DEVICE"] = "keep"
        app.launch()
        app.openOnDeviceShelf(showing: draftCover)
        let confirm = app.buttons["Remove"]
        askToRemove(draftCover, in: app)
        try app.auditOnDeviceScreen(dialog: [
            confirm, app.buttons["Cancel"],
            app.staticTexts["Remove “Harbor Proof” from this iPhone?"],
            app.staticTexts["This draft is kept only on this iPhone, so it can’t be brought back."]
        ])
        confirm.tap()
        waitUntilGone(draftCover)
        XCTAssertTrue(app.onDeviceItem(kept).exists, "Only the removed draft leaves the shelf.")

        // It stays removed after a relaunch.
        app.terminate()
        app.launch()
        let keptCover = app.onDeviceItem(kept)
        app.openOnDeviceShelf(showing: keptCover)
        XCTAssertFalse(app.onDeviceItem(draft).exists, "A removed draft must not come back.")

        // Removing the last comic leaves the empty shelf, which passes the audit too.
        askToRemove(keptCover, in: app)
        confirm.tap()
        waitUntilGone(keptCover)
        try app.auditOnDeviceScreen()
    }

    /// R97 at AX5: each cover takes the full width (one column), and Remove from this iPhone is still reached from a
    /// cover's long press, through its confirmation.
    @MainActor
    func testAtTheLargestTextSizeTheShelfIsOneColumnAndRemoveIsInReach() throws {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .portrait
        let first = UUID().uuidString, second = UUID().uuidString
        let app = XCUIApplication()
        app.launchEnvironment["COMIC_UI_TEST_SCENARIO"] = UITestLaunch.offlineScenario
        app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        app.launchEnvironment["COMIC_UI_TEST_ON_DEVICE"] = try records([
            record(id: first, title: "High Tide", captions: ["The sea comes in."], savedAt: 200),
            record(id: second, title: "Low Tide", captions: ["The sea goes out."], savedAt: 100)
        ])
        app.launch()

        let cover = app.onDeviceItem(first)
        app.openOnDeviceShelf(showing: cover)
        let windowWidth = app.windows.firstMatch.frame.width
        XCTAssertGreaterThan(cover.frame.width, windowWidth / 2,
                             "At AX5 a cover must fill the row: the shelf is one column.")

        askToRemove(cover, in: app)
        // Tapping scrolls the dialog if the largest text pushes Remove out of view, and fails if it cannot reach it.
        app.buttons["Remove"].tap()
        waitUntilGone(cover)
        XCTAssertTrue(app.onDeviceItem(second).waitForExistence(timeout: 5), "Only the removed comic leaves the shelf.")
    }

    /// Long-presses `cover`, chooses Remove from this iPhone and waits for the confirmation's Remove button.
    @MainActor
    private func askToRemove(_ cover: XCUIElement, in app: XCUIApplication,
                             file: StaticString = #filePath, line: UInt = #line) {
        cover.press(forDuration: 1.2)
        let remove = app.buttons["Remove from this iPhone"]
        XCTAssertTrue(remove.waitForExistence(timeout: 5), "A long press offers Remove from this iPhone.",
                      file: file, line: line)
        remove.tap()
        XCTAssertTrue(app.buttons["Remove"].waitForExistence(timeout: 5), "Removing asks for a confirmation first.",
                      file: file, line: line)
    }

    @MainActor
    private func waitUntilGone(_ element: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        let gone = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: element)
        XCTAssertEqual(XCTWaiter().wait(for: [gone], timeout: 5), .completed, "The removed comic is still shown.",
                       file: file, line: line)
    }

    @MainActor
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
