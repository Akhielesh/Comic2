import UIKit
import XCTest

/// A vertical comic on an iPad on its side, where other comics show facing pages: one column in the middle, as wide as it
/// reads well, that scrolls from page to page.
final class VerticalComiciPadTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testAVerticalComicFillsTheWidthAndScrolls() throws {
        continueAfterFailure = false
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/DSOriginalBird001?p=1&lang=en",
                               publication: try verticalBook(), artwork: longPicture())
        let first = columnPage(1, in: app)
        XCTAssertTrue(first.waitToExist(timeout: 30))

        XCUIDevice.shared.orientation = .landscapeLeft
        XCTAssertTrue(comesTrue(within: 30) { app.frame.width > app.frame.height })
        XCTAssertTrue(comesTrue(within: Self.wait) {
            guard let page = self.reach(acrossTheMiddleOf: app, where: Self.isOfThePicture) else { return false }
            return abs(page.upperBound - page.lowerBound - 700) < 5
                && abs((page.lowerBound + page.upperBound) / 2 - app.frame.midX) < 5
        }, "The page is as wide as it gets, and stands alone in the middle.")
        XCTAssertGreaterThan(first.frame.height, app.frame.height, "The rest of it is further down.")
        attachDesignScreenshot(app, named: "ipad-vertical-comic")

        let top = first.frame.minY
        app.swipeUp(velocity: .slow)
        XCTAssertTrue(comesTrue(within: Self.wait) { first.frame.minY < top - 100 }, "The page scrolls.")

        XCTAssertTrue(push(app) { self.isBeingRead(2, in: app) }, "The next page follows under it.")
        XCTAssertLessThan(abs(columnPage(2, in: app).frame.midX - app.frame.midX), 2)
        showReaderBars(on: "Page 2", in: app)
    }

    /// The white and the blue of `longPicture`, and what lies between them where they meet. The reader's paper around it
    /// has less blue.
    private static func isOfThePicture(red: UInt8, green: UInt8, blue: UInt8) -> Bool { blue > 240 }
}
