import XCTest

/// Reading panel by panel. A double tap brings the panel under the finger closer, and taps at the side go on from there.
/// While Read to me reads a page shown whole, the page comes closer to the panel being read, and is whole again once the
/// reading is paused.
final class ReaderGuidedReadingTests: XCTestCase {
    private static let wait: TimeInterval = 30

    @MainActor
    func testThePageComesCloserToThePanelAndIsWholeAgainInAPause() throws {
        continueAfterFailure = false
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=1&lang=hi",
                               publication: try twoPanelFixture(), artwork: twoPanelArtwork(), audio: try silentRecording())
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

    @MainActor
    func testADoubleTapOpensAPanelAndSideTapsGoOnFromThere() throws {
        continueAfterFailure = false
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=1&lang=hi",
                               publication: try twoPanelFixture(), artwork: twoPanelArtwork())
        let page = artwork(of: 1, in: app)
        XCTAssertTrue(page.waitToExist(timeout: Self.wait))
        let width = app.windows.first.frame.width
        XCTAssertLessThanOrEqual(page.frame.width, width + 1, "The page is shown whole.")

        // The book reads right to left: its right panel comes first, and its left edge goes on.
        page.coordinate(withNormalizedOffset: CGVector(dx: 0.62, dy: 0.2)).doubleTap()
        XCTAssertTrue(comesTrue(within: Self.wait) { self.isClose(page, to: .right, in: width) },
                      "A double tap should bring the panel under the finger closer.")
        attachDesignScreenshot(app, named: "panel-by-panel")

        let next = app.coordinate(withNormalizedOffset: CGVector(dx: 0.07, dy: 0.5))
        next.tap()
        XCTAssertTrue(comesTrue(within: Self.wait) { self.isClose(page, to: .left, in: width) },
                      "A tap at the side should go to the next panel.")
        next.tap()
        showReaderBars(on: "Page 2", in: app)
        XCTAssertLessThanOrEqual(artwork(of: 2, in: app).frame.width, width + 1, "A page without panels is shown whole.")

        app.coordinate(withNormalizedOffset: CGVector(dx: 0.93, dy: 0.5)).tap()
        XCTAssertTrue(comesTrue(within: Self.wait) { self.isClose(page, to: .left, in: width) },
                      "Going back should lead to the last panel of the page before.")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).doubleTap()
        XCTAssertTrue(comesTrue(within: Self.wait) { page.exists && page.frame.width <= width + 1 },
                      "Another double tap should show the whole page.")
        showReaderBars(on: "Page 1", in: app)
    }

    @MainActor
    func testADoubleTapAtTheSideOpensThePanelThereAndASingleOneTurnsThePage() throws {
        continueAfterFailure = false
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=1&lang=hi",
                               publication: try twoPanelFixture(), artwork: twoPanelArtwork())
        let page = artwork(of: 1, in: app)
        XCTAssertTrue(page.waitToExist(timeout: Self.wait))
        let width = app.windows.first.frame.width

        // The first of the two taps turns the page, and the second takes that back.
        page.coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: 0.2)).doubleTap()
        XCTAssertTrue(comesTrue(within: Self.wait) { self.isClose(page, to: .left, in: width) },
                      "A double tap at the side should bring the panel there closer.")
        // It is the page's last panel, so here too the first tap turns the page.
        let side = app.coordinate(withNormalizedOffset: CGVector(dx: 0.07, dy: 0.5))
        side.doubleTap()
        XCTAssertTrue(comesTrue(within: Self.wait) { page.exists && page.frame.width <= width + 1 },
                      "Another double tap should show the whole page.")
        showReaderBars(on: "Page 1", in: app)

        side.tap()
        showReaderBars(on: "Page 2", in: app)
    }

    private enum Side { case left, right }

    /// Whether the page has come closer, and stands with this edge just inside the screen.
    @MainActor
    private func isClose(_ page: XCUIElement, to side: Side, in width: CGFloat) -> Bool {
        guard page.exists else { return false }
        let frame = page.frame
        return frame.width > width * 1.2 && (side == .left ? frame.minX > 0 : frame.maxX < width)
    }

    @MainActor
    private func artwork(of page: Int, in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: "Page \(page) artwork").first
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
}
