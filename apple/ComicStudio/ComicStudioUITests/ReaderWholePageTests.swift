import UIKit
import XCTest

/// A comic with panels in frames, in a book with a page design, and one that opens with its cast. The app draws such pages
/// itself, so the reader opens them like any other: no web page opens by itself, turning goes on, and a copy that was
/// read opens without a connection.
/// Every picture is magenta, so the paper around the drawings is the app's.
final class ReaderWholePageTests: XCTestCase {
    private static let wait: TimeInterval = 30
    private let link = "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=1&lang=en"

    @MainActor
    func testFramedAndDesignedPagesOpenAndTurnInTheReader() throws {
        continueAfterFailure = false
        let app = launchReader(link: link, publication: try framedFixture(), artwork: magentaPicture())
        assertIsDrawnWhole("Page 1", in: app)
        XCTAssertFalse(app.webViews.first.exists, "No web page opens by itself.")
        attachDesignScreenshot(app, named: "framed-page")
        app.buttons["reader.nextPage"].tap()
        assertIsDrawnWhole("Page 2", in: app)
        attachDesignScreenshot(app, named: "designed-page")
    }

    @MainActor
    func testAKeptCopyOfAFramedComicOpensWithoutAConnection() throws {
        continueAfterFailure = false
        var app = launchApp(environment: [
            UITestLaunch.openURLKey: link,
            "COMIC_UI_TEST_OFFLINE_COPIES": "fresh",
            "COMIC_UI_TEST_PUBLICATION": try framedFixture(),
            "COMIC_UI_TEST_ARTWORK": magentaPicture().base64EncodedString()
        ])
        assertIsDrawnWhole("Page 1", in: app)
        // Turned to the end, the pages before it have long been written down.
        app.buttons["reader.nextPage"].tap()
        assertIsDrawnWhole("Page 2", in: app)
        app.buttons["reader.nextPage"].tap()
        let end = app.descendants(matching: .any).matching(identifier: "reader.end").first
        XCTAssertTrue(end.waitToExist(timeout: 15))
        quitApp(app)

        app = launchApp(environment: [
            UITestLaunch.openURLKey: link, "COMIC_UI_TEST_OFFLINE_COPIES": "keep", "COMIC_UI_TEST_NETWORK": "none"
        ])
        assertIsDrawnWhole("Page 1", in: app)
        XCTAssertFalse(app.buttons["Show transcript"].exists, "Nothing of the page is missing.")
        attachDesignScreenshot(app, named: "framed-page-offline")
    }

    @MainActor
    func testTheCastHasAPageBetweenTheCoverAndTheFirst() throws {
        continueAfterFailure = false
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=0&lang=en",
                               publication: try castFixture(), artwork: magentaPicture())
        XCTAssertTrue(page("Cover", in: app).waitToExist(timeout: Self.wait))
        app.buttons["reader.nextPage"].tap()
        assertIsDrawnWhole("Meet the cast", in: app)
        let words = page("Meet the cast", in: app).value as? String ?? ""
        XCTAssertTrue(words.contains("Maya, Lead.") && words.contains("Old Toma, Support."), "VoiceOver reads who is on it.")
        let name = app.buttons["Meet the cast"]
        XCTAssertTrue(name.waitToExist(timeout: 15), "The bar has the page's name.")
        XCTAssertEqual(name.value as? String ?? "", "", "The page has no number.")
        attachDesignScreenshot(app, named: "cast-page")
        app.buttons["reader.nextPage"].tap()
        assertIsDrawnWhole("Page 1", in: app)
        XCTAssertFalse(app.webViews.first.exists, "No web page opens by itself.")
        app.buttons["reader.previousPage"].tap()
        XCTAssertTrue(page("Meet the cast", in: app).waitToExist(timeout: 15), "It is found on the way back too.")
    }

    @MainActor
    private func page(_ name: String, in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: name + " artwork").first
    }

    /// The page shows its pictures with the paper of the sheet around them, and no way to another layout.
    @MainActor
    private func assertIsDrawnWhole(_ name: String, in app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        let art = page(name, in: app)
        XCTAssertTrue(art.waitToExist(timeout: Self.wait), "\(name) should be there.", file: file, line: line)
        // The drawings take from a third of the page to two thirds.
        XCTAssertTrue(comesTrue(within: Self.wait) {
            let drawing = self.share(of: art) { $0 > 150 && $1 < 90 && $2 > 130 }
            return drawing > 0.2 && drawing < 0.85 && self.share(of: art) { $0 > 220 && $1 > 220 && $2 > 210 } > 0.05
        }, "\(name) should show its drawings on the sheet.", file: file, line: line)
        XCTAssertFalse(app.buttons["Read original layout"].exists, "The app draws \(name) itself.", file: file, line: line)
    }

    /// The bilingual fixture as a comic of the Library, with two frames on its first page: one shows part of the page's
    /// drawing and the other a picture of its own.
    private func framedFixture() throws -> String {
        let take = "pub/K1234567890abcdefghijk/take-2-0123456789ab.webp"
        return try fixture(naming: [take]) { document in
            document["pageDesign"] = ["id": "editorial"]
            try self.frame(&document, with: take)
        }
    }

    /// The same comic with a page about two of its cast. One picture is a cut figure and the other a whole model sheet.
    private func castFixture() throws -> String {
        let pictures = ["maya", "toma"].map { "pub/K1234567890abcdefghijk/cast-\($0)-0123456789ab.webp" }
        func member(_ id: String, _ name: String, _ tier: String, _ picture: String, _ w: Int, _ h: Int) -> [String: Any] {
            let asset: [String: Any] = ["path": picture, "source": "generated", "at": 0, "w": w, "h": h]
            return ["id": id, "name": name, "tier": tier, "sheet": ["status": "ready", "history": [Any](), "asset": asset] as [String: Any]]
        }
        return try fixture(naming: pictures) { document in
            document["pageDesign"] = ["id": "editorial"]
            document["book"] = ["castPage": true]
            document["cast"] = [member("c_2", "Old Toma", "support", pictures[1], 1_536, 1_024),
                                member("c_1", "Maya", "lead", pictures[0], 768, 1_024)]
        }
    }

    private func fixture(naming pictures: [String], change: (inout [String: Any]) throws -> Void) throws -> String {
        var fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(try bilingualStoryFixture().utf8)) as? [String: Any])
        var publication = try XCTUnwrap(fixture["publication"] as? [String: Any])
        publication["visibility"] = "public"
        fixture["publication"] = publication
        var urls = try XCTUnwrap(fixture["urls"] as? [String: String])
        for picture in pictures {
            urls[picture] = "https://bdjfmxfmhqhzvgrhbbzm.supabase.co/storage/v1/object/public/comic-assets/" + picture
        }
        fixture["urls"] = urls
        var document = try XCTUnwrap(fixture["doc"] as? [String: Any])
        try change(&document)
        fixture["doc"] = document
        return String(decoding: try JSONSerialization.data(withJSONObject: fixture), as: UTF8.self)
    }

    private func frame(_ document: inout [String: Any], with take: String) throws {
        var pages = try XCTUnwrap(document["pages"] as? [[String: Any]])
        var panels = try XCTUnwrap(pages[0]["panels"] as? [[String: Any]])
        panels[0]["frame"] = ["box": ["x": 0.08, "y": 0.06, "w": 0.84, "h": 0.4]]
        panels[1]["frame"] = ["box": ["x": 0.08, "y": 0.52, "w": 0.84, "h": 0.4], "src": ["path": take]] as [String: Any]
        var render = try XCTUnwrap(pages[0]["render"] as? [String: Any])
        let cut: [String: Any] = ["panelId": "pn_1_1", "drawn": 1, "box": ["x": 0, "y": 0, "w": 1, "h": 0.5], "conf": 1]
        render["cuts"] = ["status": "ok", "by": "both", "at": 0, "cuts": [cut]] as [String: Any]
        pages[0].merge(["artMode": "panels", "panels": panels, "render": render] as [String: Any]) { $1 }
        document["pages"] = pages
    }
}
