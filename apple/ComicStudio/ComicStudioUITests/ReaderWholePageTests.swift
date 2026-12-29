import UIKit
import XCTest

/// A comic with panels in frames, in a book with a page design. The app draws its pages itself, so the reader opens them
/// like any other: no web page opens by itself, turning goes on, and a copy that was read opens without a connection.
/// Every picture is magenta, so the paper around the drawings is the app's.
final class ReaderWholePageTests: XCTestCase {
    private static let wait: TimeInterval = 30
    private let link = "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=1&lang=en"

    @MainActor
    func testFramedAndDesignedPagesOpenAndTurnInTheReader() throws {
        continueAfterFailure = false
        let app = launchReader(link: link, publication: try framedFixture(), artwork: magentaPicture())
        assertIsDrawnWhole(page: 1, in: app)
        XCTAssertFalse(app.webViews.first.exists, "No web page opens by itself.")
        attachDesignScreenshot(app, named: "framed-page")
        app.buttons["reader.nextPage"].tap()
        assertIsDrawnWhole(page: 2, in: app)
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
        assertIsDrawnWhole(page: 1, in: app)
        // Turned to the end, the pages before it have long been written down.
        app.buttons["reader.nextPage"].tap()
        assertIsDrawnWhole(page: 2, in: app)
        app.buttons["reader.nextPage"].tap()
        let end = app.descendants(matching: .any).matching(identifier: "reader.end").first
        XCTAssertTrue(end.waitToExist(timeout: 15))
        quitApp(app)

        app = launchApp(environment: [
            UITestLaunch.openURLKey: link, "COMIC_UI_TEST_OFFLINE_COPIES": "keep", "COMIC_UI_TEST_NETWORK": "none"
        ])
        assertIsDrawnWhole(page: 1, in: app)
        XCTAssertFalse(app.buttons["Show transcript"].exists, "Nothing of the page is missing.")
        attachDesignScreenshot(app, named: "framed-page-offline")
    }

    /// The page shows its pictures with the paper of the sheet around them, and no way to another layout.
    @MainActor
    private func assertIsDrawnWhole(page: Int, in app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        let art = app.descendants(matching: .any).matching(identifier: "Page \(page) artwork").first
        XCTAssertTrue(art.waitToExist(timeout: Self.wait), "Page \(page) should be there.", file: file, line: line)
        // The drawings take about half of the first page and two thirds of the second.
        XCTAssertTrue(comesTrue(within: Self.wait) {
            let drawing = self.share(of: art) { $0 > 150 && $1 < 90 && $2 > 130 }
            return drawing > 0.2 && drawing < 0.85 && self.share(of: art) { $0 > 235 && $1 > 235 && $2 > 235 } > 0.05
        }, "Page \(page) should show its drawings on the sheet.", file: file, line: line)
        XCTAssertFalse(app.buttons["Read original layout"].exists, "The app draws page \(page) itself.", file: file, line: line)
    }

    /// The bilingual fixture as a comic of the Library, with two frames on its first page: one shows part of the page's
    /// drawing and the other a picture of its own.
    private func framedFixture() throws -> String {
        var fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(try bilingualStoryFixture().utf8)) as? [String: Any])
        var publication = try XCTUnwrap(fixture["publication"] as? [String: Any])
        publication["visibility"] = "public"
        fixture["publication"] = publication
        let take = "pub/K1234567890abcdefghijk/take-2-0123456789ab.webp"
        var urls = try XCTUnwrap(fixture["urls"] as? [String: String])
        urls[take] = "https://bdjfmxfmhqhzvgrhbbzm.supabase.co/storage/v1/object/public/comic-assets/" + take
        fixture["urls"] = urls

        var document = try XCTUnwrap(fixture["doc"] as? [String: Any])
        document["pageDesign"] = ["id": "editorial"]
        var pages = try XCTUnwrap(document["pages"] as? [[String: Any]])
        var panels = try XCTUnwrap(pages[0]["panels"] as? [[String: Any]])
        panels[0]["frame"] = ["box": ["x": 0.08, "y": 0.06, "w": 0.84, "h": 0.4]]
        panels[1]["frame"] = ["box": ["x": 0.08, "y": 0.52, "w": 0.84, "h": 0.4], "src": ["path": take]] as [String: Any]
        var render = try XCTUnwrap(pages[0]["render"] as? [String: Any])
        let cut: [String: Any] = ["panelId": "pn_1_1", "drawn": 1, "box": ["x": 0, "y": 0, "w": 1, "h": 0.5], "conf": 1]
        render["cuts"] = ["status": "ok", "by": "both", "at": 0, "cuts": [cut]] as [String: Any]
        pages[0].merge(["artMode": "panels", "panels": panels, "render": render] as [String: Any]) { $1 }
        document["pages"] = pages
        fixture["doc"] = document
        return String(decoding: try JSONSerialization.data(withJSONObject: fixture), as: UTF8.self)
    }
}
