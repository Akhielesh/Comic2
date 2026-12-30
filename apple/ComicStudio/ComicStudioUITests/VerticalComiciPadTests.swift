import UIKit
import XCTest

/// A vertical comic on an iPad on its side, where other comics show facing pages: one page, as wide as it reads well, that
/// scrolls, and a swipe to the next one.
final class VerticalComiciPadTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testAVerticalComicFillsTheWidthAndScrolls() throws {
        continueAfterFailure = false
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/DSOriginalBird001?p=1&lang=en",
                               publication: try verticalBook(), artwork: longPicture())
        let first = artwork(of: 1, in: app), second = artwork(of: 2, in: app)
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

        app.swipeLeft()
        XCTAssertTrue(comesTrue(within: Self.wait) { second.exists && abs(second.frame.midX - app.frame.midX) < 2 },
                      "A swipe goes on to the next page.")
    }

    /// The parrots' page six times, as a vertical comic.
    private func verticalBook() throws -> String {
        try parrotBook { document in
            var format = document["format"] as? [String: Any] ?? [:]
            format["kind"] = "webtoon"
            document["format"] = format
            guard let page = (document["pages"] as? [[String: Any]])?.first else { return }
            document["pages"] = (1...6).map { number in
                page.merging(["id": "page-\(number)", "n": number]) { $1 }
            }
        }
    }

    /// Not so long that any comic's page of this shape would scroll, and long enough to be small on every iPad's height.
    private func longPicture() -> Data {
        UIGraphicsImageRenderer(size: CGSize(width: 450, height: 1_000)).pngData { draw in
            UIColor.white.setFill()
            draw.fill(CGRect(x: 0, y: 0, width: 450, height: 1_000))
            UIColor.systemBlue.setFill()
            for row in 0..<4 { draw.fill(CGRect(x: 20, y: 20 + row * 245, width: 410, height: 225)) }
        }
    }

    /// The white and the blue of `longPicture`, and what lies between them where they meet. The reader's paper around it
    /// has less blue.
    private static func isOfThePicture(red: UInt8, green: UInt8, blue: UInt8) -> Bool { blue > 240 }

    @MainActor
    private func artwork(of page: Int, in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: "Page \(page) artwork").first
    }
}
