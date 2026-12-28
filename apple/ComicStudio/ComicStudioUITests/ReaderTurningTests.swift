import XCTest

/// Turning pages by hand in a right-to-left comic: a tap at the edge and a swipe turn the page and hide the bars, and a
/// tap in the middle brings them back.
final class ReaderTurningTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testEdgeTapsAndSwipesTurnInTheReadingDirection() throws {
        continueAfterFailure = false
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=2&lang=hi",
                               publication: try bilingualStoryFixture())
        XCTAssertTrue(artwork(of: 2, in: app).waitForExistence(timeout: 30))
        let next = app.buttons["reader.nextPage"]
        XCTAssertTrue(next.waitForExistence(timeout: Self.wait))

        // The book reads right to left, so its right edge goes back.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.93, dy: 0.5)).tap()
        XCTAssertTrue(artwork(of: 1, in: app).waitForExistence(timeout: Self.wait))
        waitForDismissal(of: next)

        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        XCTAssertTrue(app.buttons["Page 1"].waitForExistence(timeout: Self.wait))

        app.swipeRight()
        XCTAssertTrue(artwork(of: 2, in: app).waitForExistence(timeout: Self.wait))
        waitForDismissal(of: next)
    }

    @MainActor
    private func artwork(of page: Int, in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: "Page \(page) artwork").firstMatch
    }
}
