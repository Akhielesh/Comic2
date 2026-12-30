import XCTest

/// A link to a comic that is not out yet: when it comes, the system's own sheet for a calendar, and Read now once the
/// device's clock says that it is out.
final class ComicStillToComeTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testItSaysWhenItComesAndOpensOnOneRequestOnceItIsOut() throws {
        continueAfterFailure = false
        let third = SeriesScript.third
        let app = launchApp(environment: try SeriesScript.environment(opening: third,
                                                                      answers: [third: [SeriesScript.teaser()]]))
        let calendar = app.buttons["teaser.calendar"]
        XCTAssertTrue(calendar.waitToExist(timeout: 30))
        XCTAssertEqual(app.staticTexts["publishedPage.overline"].label, "Coming soon · Issue 3 of Moon Pirates")
        XCTAssertTrue(app.staticTexts["teaser.when"].label.hasPrefix("Out "))
        XCTAssertFalse(app.buttons["teaser.read"].exists)
        attachDesignScreenshot(app, named: "coming-soon")

        scroll(app, to: calendar)
        calendar.tap()
        let sheet = app.descendants(matching: .any).matching(identifier: "calendarSheet").first
        XCTAssertTrue(sheet.waitToExist(timeout: 30), "The system's sheet needs no permission.")
        cancel(sheet, in: app)
        XCTAssertTrue(waitUntil(calendar, isHittable: true), "Cancel comes back to the page.")

        // Four days later. The server answers with the teaser on opening and to the first tap, then with the comic.
        let answers: [Any] = [SeriesScript.teaser(), SeriesScript.teaser(), SeriesScript.issue(third), "gone"]
        let later = launchApp(environment: try SeriesScript.environment(opening: third, answers: [third: answers], day: 4))
        let read = later.buttons["teaser.read"]
        XCTAssertTrue(read.waitToExist(timeout: 30))
        XCTAssertEqual(later.staticTexts["publishedPage.overline"].label, "Out now · Issue 3 of Moon Pirates")
        XCTAssertFalse(later.buttons["teaser.calendar"].exists)
        scroll(later, to: read)
        read.tap()
        let answer = later.staticTexts["teaser.answer"]
        XCTAssertTrue(answer.waitToExist(timeout: Self.wait), "One tap is one request.")
        XCTAssertEqual(answer.label, "It isn’t out just yet. Try again in a moment.")
        attachDesignScreenshot(later, named: "out-now")
        XCTAssertTrue(waitUntil(read, isHittable: true))
        read.tap()
        XCTAssertTrue(later.buttons["reader.series"].waitToExist(timeout: 30), "The comic opens in its place.")
        XCTAssertTrue(later.buttons["Page 1"].waitToExist(timeout: Self.wait))
    }

    /// The system draws its sheet outside the app. Where XCTest cannot read its Cancel, the corner it stands in is tapped.
    @MainActor
    private func cancel(_ sheet: XCUIElement, in app: XCUIApplication) {
        let button = app.buttons["Cancel"]
        let discard = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Discard")).first
        _ = button.waitToExist(timeout: Self.wait)
        for _ in 0..<4 {
            if discard.exists {
                discard.tap()
            } else if button.exists {
                button.tap()
            } else {
                sheet.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0)).withOffset(CGVector(dx: 44, dy: 32)).tap()
            }
            if comesTrue(within: 5, { !sheet.exists }) { return }
        }
        waitForDismissal(of: sheet)
    }
}
