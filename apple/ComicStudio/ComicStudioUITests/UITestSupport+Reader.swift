import UIKit
import XCTest

/// Helpers for the reader's own tests.
extension XCTestCase {
    /// Taps the middle of the page until the reader's bars show the page with this name. A tap while a page still turns
    /// can be lost, and a second one a moment after the first would hide the bars again, so each has its time.
    @MainActor
    func showReaderBars(on page: String, in app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        let control = app.buttons[page]
        for _ in 0..<3 where !control.exists {
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.4)).tap()
            if control.waitToExist(timeout: 15) { return }
        }
        XCTAssertTrue(control.exists, "The reader's bars should show \(page).", file: file, line: line)
    }

    /// The open transcript's line with these words.
    @MainActor
    func transcriptLine(_ words: String, in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: "reader.transcriptText").first
            .descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", words)).first
    }

    /// Two panels over an empty lower half, so a screenshot shows where the page is.
    func twoPanelArtwork() -> Data {
        UIGraphicsImageRenderer(size: CGSize(width: 400, height: 600)).pngData { draw in
            UIColor.white.setFill()
            draw.fill(CGRect(x: 0, y: 0, width: 400, height: 600))
            UIColor.systemBlue.setFill()
            draw.fill(CGRect(x: 0, y: 0, width: 192, height: 240))
            draw.fill(CGRect(x: 208, y: 0, width: 192, height: 240))
        }
    }
}
