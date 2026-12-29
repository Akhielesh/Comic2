import UIKit
import XCTest

/// While Read to me reads a page shown whole, the page comes closer to the panel being read, and is whole again once
/// the reading is paused.
final class ReaderGuidedReadingTests: XCTestCase {
    private static let wait: TimeInterval = 30

    @MainActor
    func testThePageComesCloserToThePanelAndIsWholeAgainInAPause() throws {
        continueAfterFailure = false
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=1&lang=hi",
                               publication: try twoPanelFixture(), artwork: pageArtwork(), audio: try silentRecording())
        let page = app.descendants(matching: .any).matching(identifier: "Page 1 artwork").first
        XCTAssertTrue(page.waitToExist(timeout: Self.wait))
        let width = app.windows.first.frame.width
        XCTAssertLessThanOrEqual(page.frame.width, width + 1, "The page is shown whole.")

        let readToMe = app.buttons["reader.readToMe"]
        XCTAssertTrue(readToMe.waitToExist(timeout: Self.wait))
        readToMe.tap()
        XCTAssertTrue(comesTrue(within: Self.wait) { page.frame.width > width * 1.2 },
                      "The panel being read should fill more of the screen.")
        attachDesignScreenshot(app, named: "read-to-me-panel")

        pauseReading(in: app, timeout: Self.wait)
        XCTAssertTrue(comesTrue(within: Self.wait) { page.frame.width <= width + 1 },
                      "A pause should show the whole page again.")
    }

    /// The bilingual fixture as plain artwork, with its first page's two panels side by side and a recording for each
    /// of their lines.
    private func twoPanelFixture() throws -> String {
        let data = Data(try fullyRecordedFixture().utf8)
        var fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        var document = try XCTUnwrap(fixture["doc"] as? [String: Any])
        document["pageDesign"] = nil
        var format = try XCTUnwrap(document["format"] as? [String: Any])
        format["lettering"] = "in_art"
        document["format"] = format

        var cast = try XCTUnwrap(document["castAudio"] as? [String: Any])
        var editions = try XCTUnwrap(cast["editions"] as? [String: [String: Any]])
        let recording = try XCTUnwrap(editions["hi"]?["ln_end"])
        for line in ["ln_sound", "ln_go", "ln_caption"] { editions["hi"]?[line] = recording }
        cast["editions"] = editions
        document["castAudio"] = cast

        var pages = try XCTUnwrap(document["pages"] as? [[String: Any]])
        let first = try XCTUnwrap(pages.firstIndex { $0["n"] as? Int == 1 })
        let boxes: [[String: Double]] = [["x": 0, "y": 0, "w": 0.48, "h": 0.4], ["x": 0.52, "y": 0, "w": 0.48, "h": 0.4]]
        let render: [String: Any] = [
            "asset": ["path": "pub/K1234567890abcdefghijk/page-0123456789ab.webp"],
            "qc": ["panelBoxes": boxes]
        ]
        pages[first]["render"] = render
        document["pages"] = pages
        fixture["doc"] = document
        return String(decoding: try JSONSerialization.data(withJSONObject: fixture), as: UTF8.self)
    }

    /// Two panels over an empty lower half, so the screenshot shows where the page went.
    private func pageArtwork() -> Data {
        UIGraphicsImageRenderer(size: CGSize(width: 400, height: 600)).pngData { draw in
            UIColor.white.setFill()
            draw.fill(CGRect(x: 0, y: 0, width: 400, height: 600))
            UIColor.systemBlue.setFill()
            draw.fill(CGRect(x: 0, y: 0, width: 192, height: 240))
            draw.fill(CGRect(x: 208, y: 0, width: 192, height: 240))
        }
    }
}
