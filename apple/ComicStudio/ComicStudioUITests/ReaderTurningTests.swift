import UIKit
import XCTest

/// Turning pages by hand in a right-to-left comic: a tap at the edge and a swipe turn the page and hide the bars, and a
/// tap in the middle brings them back. The bars stay for a person who wants their buttons on screen.
final class ReaderTurningTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testEdgeTapsAndSwipesTurnInTheReadingDirection() throws {
        continueAfterFailure = false
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=2&lang=hi",
                               publication: try bilingualStoryFixture())
        XCTAssertTrue(artwork(of: 2, in: app).waitToExist(timeout: 30))
        let next = app.buttons["reader.nextPage"]
        XCTAssertTrue(next.waitToExist(timeout: Self.wait))

        // The book reads right to left, so its right edge goes back.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.93, dy: 0.5)).tap()
        XCTAssertTrue(artwork(of: 1, in: app).waitToExist(timeout: Self.wait))
        waitForDismissal(of: next)

        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        XCTAssertTrue(app.buttons["Page 1"].waitToExist(timeout: Self.wait))

        app.swipeRight()
        XCTAssertTrue(artwork(of: 2, in: app).waitToExist(timeout: Self.wait))
        waitForDismissal(of: next)
    }

    /// The switch is in Reader settings, which lead to the page about turning and zooming as well.
    @MainActor
    func testTheButtonsStayForAPersonWhoWantsThem() throws {
        continueAfterFailure = false
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=1&lang=hi",
                               publication: try pictureFixture(withRecordings: true), artwork: footedArtwork(),
                               audio: try silentRecording())
        XCTAssertTrue(artwork(of: 1, in: app).waitToExist(timeout: 30))
        openSettings(in: app)
        let keeps = app.switches["reader.settings.keepsButtons"], gestures = app.buttons["reader.settings.gestures"]
        scroll(app, to: keeps)
        XCTAssertEqual(keeps.value as? String, "0", "The bars go by themselves until a person wants them to stay.")
        // The row's element may be as wide as the list, and only the control at its end answers a tap.
        keeps.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 0.5)).withOffset(CGVector(dx: -36, dy: 0)).tap()
        XCTAssertTrue(comesTrue(within: Self.wait) { keeps.value as? String == "1" })
        attachDesignScreenshot(app, named: "reader-settings")
        try auditControls(["reader.settings.pageTurn", "reader.settings.room", "reader.settings.keepScreenOn",
                           "reader.settings.keepsButtons"], of: app)
        scroll(app, to: gestures)
        attachDesignScreenshot(app, named: "reader-settings-end")
        gestures.tap()
        let page = app.navigationBars["How to turn and zoom"]
        XCTAssertTrue(page.waitToExist(timeout: Self.wait))
        XCTAssertTrue(app.descendants(matching: .any)
            .matching(NSPredicate(format: "label == %@", "Swipe, or tap a side of the page, to turn it.")).first
            .waitToExist(timeout: Self.wait), "The first line says how a page is turned.")
        attachDesignScreenshot(app, named: "reader-gestures")
        try auditAccessibility(of: app) { $0.isListRowMovedOffScreen }
        page.buttons.first.tap()
        let done = app.buttons["reader.settings.done"]
        XCTAssertTrue(waitUntil(done, isHittable: true))
        done.tap()
        waitForDismissal(of: done)

        // The book reads right to left, so its left edge goes on.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.07, dy: 0.5)).tap()
        XCTAssertTrue(app.buttons["Page 2"].waitToExist(timeout: Self.wait))
        let next = app.buttons["reader.nextPage"]
        XCTAssertTrue(waitUntil(next, isHittable: true), "The bars stay when the page turns.")
        XCTAssertTrue(artwork(of: 2, in: app).waitToExist(timeout: Self.wait))
        // The page's element is all the room it has, so the ends of its picture are looked for on the screen.
        XCTAssertTrue(comesTrue(within: Self.wait) {
            self.share(of: app) { $0 > 150 && $1 < 90 && $2 > 130 } > 0.02
        }, "The page ends above the bar.")
        XCTAssertGreaterThan(share(of: app) { $0 < 90 && $1 > 120 && $2 < 110 }, 0.02, "It begins under the navigation bar.")
        attachDesignScreenshot(app, named: "reader-buttons-stay")

        // A tap in the middle changes nothing.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        app.swipeLeft()
        XCTAssertTrue(app.buttons["Page 1"].waitToExist(timeout: Self.wait))
        XCTAssertTrue(waitUntil(next, isHittable: true))

        // Read to me's bar has no page buttons on a phone held upright, so the reader's own stay beside it.
        app.buttons["reader.readToMe"].tap()
        pauseReading(in: app, timeout: Self.wait)
        XCTAssertFalse(app.buttons["readToMe.nextPage"].exists)
        XCTAssertTrue(waitUntil(next, isHittable: true))
        attachDesignScreenshot(app, named: "reader-buttons-stay-reading")
        next.tap()
        XCTAssertTrue(app.buttons["Page 2"].waitToExist(timeout: Self.wait))
    }

    /// They open at half the height, where a swipe in the middle of the screen can miss them: pulled up, they fill it.
    @MainActor
    private func openSettings(in app: XCUIApplication) {
        let more = app.buttons["reader.more"], settings = app.buttons["Reader settings"]
        XCTAssertTrue(waitUntil(more, isHittable: true))
        more.tap()
        XCTAssertTrue(settings.waitToExist(timeout: Self.wait))
        settings.tap()
        let bar = app.navigationBars["Reader settings"]
        XCTAssertTrue(waitUntil(app.buttons["reader.settings.done"], isHittable: true))
        bar.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
            .press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.08)))
        XCTAssertTrue(comesTrue(within: Self.wait) { bar.frame.minY < app.frame.height * 0.25 })
    }

    @MainActor
    private func artwork(of page: Int, in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: "Page \(page) artwork").first
    }

    /// Two panels between a green head and a magenta foot, nearly in the shape of a phone's screen: were a bar to lie over
    /// the page, it would cover one of them.
    private func footedArtwork() -> Data {
        UIGraphicsImageRenderer(size: CGSize(width: 400, height: 760)).pngData { draw in
            UIColor.white.setFill()
            draw.fill(CGRect(x: 0, y: 0, width: 400, height: 760))
            UIColor.systemBlue.setFill()
            draw.fill(CGRect(x: 0, y: 0, width: 192, height: 240))
            draw.fill(CGRect(x: 208, y: 0, width: 192, height: 240))
            UIColor(red: 0.85, green: 0, blue: 0.75, alpha: 1).setFill()
            draw.fill(CGRect(x: 0, y: 730, width: 400, height: 30))
            UIColor(red: 0, green: 0.6, blue: 0.25, alpha: 1).setFill()
            draw.fill(CGRect(x: 0, y: 0, width: 400, height: 30))
        }
    }

    /// The bilingual fixture with its words in the pictures, so a page is its picture and nothing else. With recordings a
    /// reading lasts and needs no voice from the simulator.
    private func pictureFixture(withRecordings: Bool = false) throws -> String {
        let data = Data(try bilingualStoryFixture().utf8)
        var fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        var document = try XCTUnwrap(fixture["doc"] as? [String: Any])
        document["pageDesign"] = nil
        var format = try XCTUnwrap(document["format"] as? [String: Any])
        format["lettering"] = "in_art"
        document["format"] = format
        if withRecordings {
            let recorded = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(try fullyRecordedFixture().utf8))
                                         as? [String: Any])
            var cast = try XCTUnwrap((recorded["doc"] as? [String: Any])?["castAudio"] as? [String: Any])
            var editions = try XCTUnwrap(cast["editions"] as? [String: [String: Any]])
            let recording = try XCTUnwrap(editions["hi"]?["ln_end"])
            for line in ["ln_sound", "ln_go", "ln_caption"] { editions["hi"]?[line] = recording }
            cast["editions"] = editions
            document["castAudio"] = cast
            fixture["urls"] = recorded["urls"]
        }
        fixture["doc"] = document
        return String(decoding: try JSONSerialization.data(withJSONObject: fixture), as: UTF8.self)
    }
}
