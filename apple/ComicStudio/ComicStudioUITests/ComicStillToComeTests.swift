import XCTest

/// A link to a comic that is not out yet: when it comes, the system's own sheet for a calendar, Read now once the
/// device's clock says that it is out, and Try again while the server says that it is not.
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
        cancelCalendar(sheet, in: app)
        XCTAssertTrue(waitUntil(calendar, isHittable: true), "Cancel comes back to the page.")

        // Four days later. The server answers with the teaser on opening and to the first tap, then with the comic.
        let answers: [Any] = [SeriesScript.teaser(), SeriesScript.teaser(), SeriesScript.issue(third), "gone"]
        let later = launchApp(environment: try SeriesScript.environment(opening: third, answers: [third: answers], day: 4))
        let read = later.buttons["teaser.read"]
        XCTAssertTrue(read.waitToExist(timeout: 30))
        XCTAssertEqual(later.staticTexts["publishedPage.overline"].label, "Out now · Issue 3 of Moon Pirates")
        XCTAssertEqual(read.label, "Read now")
        XCTAssertFalse(later.buttons["teaser.calendar"].exists)
        attachDesignScreenshot(later, named: "out-now")
        scroll(later, to: read)
        read.tap()
        let answer = later.staticTexts["teaser.answer"]
        XCTAssertTrue(answer.waitToExist(timeout: Self.wait), "One tap is one request.")
        XCTAssertEqual(answer.label, "It opens in a moment. Try again shortly.")
        XCTAssertEqual(later.staticTexts["publishedPage.overline"].label, "Almost here · Issue 3 of Moon Pirates")
        XCTAssertTrue(waitUntil(read, isHittable: true))
        XCTAssertEqual(read.label, "Try again")
        attachDesignScreenshot(later, named: "almost-here")
        read.tap()
        XCTAssertTrue(later.buttons["reader.series"].waitToExist(timeout: 30), "The comic opens in its place.")
        XCTAssertTrue(later.buttons["Page 1"].waitToExist(timeout: Self.wait))
    }
}
