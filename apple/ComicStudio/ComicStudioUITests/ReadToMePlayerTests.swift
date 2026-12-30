import UIKit
import XCTest

/// Read to me's bar: it shows the line being read, moves by line, and turns the page when the next line is on another.
/// A tap on the page brings the reader's row back, with the bar as one panel. A line longer than its place moves along
/// with the voice, until a finger moves it. A page longer than the screen goes along with the balloon being read.
final class ReadToMePlayerTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testTheBarMovesByLineAndTurnsThePage() throws {
        continueAfterFailure = false
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=0&lang=hi",
                               publication: try fullyRecordedFixture(), audio: try silentRecording())
        let readToMe = app.buttons["reader.readToMe"]
        XCTAssertTrue(readToMe.waitToExist(timeout: 30))
        let cover = app.buttons["Cover"]
        XCTAssertTrue(cover.exists)
        XCTAssertEqual(cover.value as? String, "Rated PG", "The rating is said once, with the cover.")
        readToMe.tap()
        pauseReading(in: app, timeout: Self.wait)

        // On a phone held upright the bar has five controls, far enough apart for a thumb.
        let controls = ["speed", "previousLine", "playPause", "nextLine", "sleepTimer"].map { name in
            app.descendants(matching: .any).matching(identifier: "readToMe." + name).first.frame
        }
        XCTAssertGreaterThan(controls.map { min($0.width, $0.height) }.min() ?? 0, 43, "\(controls)")
        for (one, other) in zip(controls, controls.dropFirst()) {
            XCTAssertGreaterThan(other.minX - one.maxX, 20, "\(controls)")
        }
        XCTAssertFalse(app.buttons["readToMe.nextPage"].exists, "A tap at the side turns the page.")

        let line = app.staticTexts["readToMe.line"]
        XCTAssertTrue(line.waitToExist(timeout: Self.wait))
        // From the cover's title: its tagline, then page 2, since page 1 is withheld from the narrator.
        for _ in 1...2 {
            let before = line.label
            app.buttons["readToMe.nextLine"].tap()
            let moved = app.staticTexts.matching(identifier: "readToMe.line")
                .matching(NSPredicate(format: "label != %@", before)).first
            XCTAssertTrue(moved.waitToExist(timeout: Self.wait))
        }
        let art = app.descendants(matching: .any).matching(identifier: "Page 2 artwork").first
        XCTAssertTrue(art.waitToExist(timeout: Self.wait))
        showReaderBars(on: "Page 2", in: app)
        attachDesignScreenshot(app, named: "read-to-me-bar")
    }

    /// At the largest text size, where most lines are longer than their place. The page is full of such lines, so one of
    /// them is being read however long the simulator takes to look.
    @MainActor
    func testALongLineMovesAlongUntilAFingerMovesIt() throws {
        continueAfterFailure = false
        let app = launchApp(environment: [
            UITestLaunch.openURLKey: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=2&lang=hi",
            "COMIC_UI_TEST_PUBLICATION": try longLinesFixture(),
            "COMIC_UI_TEST_ARTWORK": twoPanelArtwork().base64EncodedString(),
            "COMIC_UI_TEST_AUDIO": try silentRecording().base64EncodedString()
        ], arguments: UITestLaunch.largestTextArguments)
        let readToMe = app.buttons["reader.readToMe"]
        XCTAssertTrue(readToMe.waitToExist(timeout: 30))
        readToMe.tap()

        // Play stands under the line's place, so a line that reaches past Play's top has words that do not show yet.
        let line = app.staticTexts["readToMe.line"]
        let play = app.buttons["readToMe.playPause"]
        XCTAssertTrue(play.waitToExist(timeout: Self.wait))
        XCTAssertTrue(line.waitToExist(timeout: Self.wait))
        let showsItsEnd = { line.frame.maxY <= play.frame.minY }
        XCTAssertGreaterThan(line.frame.height, play.frame.height * 3, "The line should be longer than its place.")
        XCTAssertTrue(comesTrue(within: 150, showsItsEnd), "The last words should show while they are read.")
        attachDesignScreenshot(app, named: "read-to-me-long-line")

        let words = line.label
        let lastRow = line.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.95))
        lastRow.press(forDuration: 0.05, thenDragTo: lastRow.withOffset(CGVector(dx: 0, dy: 120)),
                      withVelocity: .slow, thenHoldForDuration: 0.2)
        XCTAssertTrue(comesTrue(within: Self.wait) { !showsItsEnd() }, "A finger can go back to the words before.")
        XCTAssertFalse(comesTrue(within: 3) { showsItsEnd() && line.label == words },
                       "The words stay where the finger left them until the next line.")
    }

    /// Two captions stand at the top of the page and four near its end, within one screen of each other, so the third is in
    /// sight from its own turn on, however long the simulator takes to look.
    @MainActor
    func testALongPageGoesAlongWithTheBalloonBeingRead() throws {
        continueAfterFailure = false
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=2&lang=hi",
                               publication: try longPageFixture(), artwork: tower(), audio: try silentRecording())
        let art = app.descendants(matching: .any).matching(identifier: "Page 2 artwork").first
        XCTAssertTrue(art.waitToExist(timeout: 30))
        let play = app.buttons["readToMe.playPause"]
        let showsTheThird = {
            let page = art.frame, end = play.exists ? play.frame.minY : app.frame.maxY
            return page.minY + page.height * Self.places[2] > 0 && page.minY + page.height * (Self.places[2] + 0.02) < end
        }
        XCTAssertFalse(showsTheThird(), "The page is longer than the screen.")

        let readToMe = app.buttons["reader.readToMe"]
        XCTAssertTrue(readToMe.waitToExist(timeout: Self.wait))
        readToMe.tap()
        let line = app.staticTexts["readToMe.line"], next = app.buttons["readToMe.nextLine"]
        XCTAssertTrue(line.waitToExist(timeout: Self.wait))
        for _ in 1...2 {
            let before = line.label
            XCTAssertTrue(waitUntil(next, isHittable: true))
            next.tap()
            let moved = app.staticTexts.matching(identifier: "readToMe.line")
                .matching(NSPredicate(format: "label != %@", before)).first
            XCTAssertTrue(moved.waitToExist(timeout: Self.wait))
        }
        XCTAssertTrue(comesTrue(within: Self.wait, showsTheThird), "The page scrolls to the balloon being read.")
        attachDesignScreenshot(app, named: "read-to-me-balloon")
    }

    /// Where the captions stand on the long page, in parts of its height.
    private static let places = [0.03, 0.3, 0.7, 0.77, 0.84, 0.91]

    /// Page 2 is one drawing with six captions over it, each with thirty seconds of a recording.
    private func longPageFixture() throws -> String {
        let json = try recordedFixture(pageTwo: [
            "The tide is low, and the path to the light is dry.", "Nobody has walked it since the storm.",
            "Somebody left a lamp on the lowest step.", "It is still warm.", "The door is open.",
            "And up there the light goes round."
        ])
        var fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any])
        var document = try XCTUnwrap(fixture["doc"] as? [String: Any])
        document["pageDesign"] = nil
        var pages = try XCTUnwrap(document["pages"] as? [[String: Any]])
        pages[1]["balloons"] = Self.places.enumerated().map { number, place in
            ["lineId": "ln_two_\(number)", "x": number % 2 == 0 ? 0.08 : 0.42, "y": place, "w": 0.5, "pinned": true] as [String: Any]
        }
        document["pages"] = pages
        fixture["doc"] = document
        return String(decoding: try JSONSerialization.data(withJSONObject: fixture), as: UTF8.self)
    }

    /// A lighthouse at dusk, four times as tall as wide.
    private func tower() -> Data {
        UIGraphicsImageRenderer(size: CGSize(width: 400, height: 1_600)).pngData { draw in
            UIColor(red: 0.13, green: 0.2, blue: 0.3, alpha: 1).setFill()
            draw.fill(CGRect(x: 0, y: 0, width: 400, height: 1_600))
            let red = UIColor(red: 0.75, green: 0.3, blue: 0.25, alpha: 1), cream = UIColor(red: 0.85, green: 0.82, blue: 0.75, alpha: 1)
            for floor in 0..<8 {
                (floor % 2 == 0 ? red : cream).setFill()
                draw.fill(CGRect(x: 140, y: 120 + floor * 170, width: 120, height: 170))
            }
        }
    }

    /// Page 2 with twelve lines, each with thirty seconds of a recording. No two next to each other are the same.
    private func longLinesFixture() throws -> String {
        let texts = ["The lanterns went out, and the long street was quiet.",
                     "Nobody saw the small boat leave before it was light."]
        return try recordedFixture(pageTwo: (0..<12).map { texts[$0 % 2] })
    }
}
