import XCTest

/// Helpers for a page that is still waiting for its picture, or whose picture does not come.
extension XCTestCase {
    /// Lets the pictures come that `COMIC_UI_TEST_ARTWORK_LATE` keeps on their way.
    @MainActor
    func letPicturesCome() {
        let name = "ai.dreamstreamstudio.comicstudio.artwork"
        CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(),
                                             CFNotificationName(name as CFString), nil, nil, true)
    }

    /// Closes the words that open with a comic at the largest text sizes, so the page has the whole screen.
    @MainActor
    func closeOpenTranscript(in app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        let done = app.buttons["reader.transcript.done"]
        XCTAssertTrue(waitUntil(done, isHittable: true, timeout: 30), file: file, line: line)
        done.tap()
        waitForDismissal(of: done, file: file, line: line)
    }

    /// The audit of a page at the largest text size, which leaves the audit's own check of that nothing to try. What runs
    /// under the bars scrolls into the clear, and a button that has nothing to do is dimmed.
    @MainActor
    func auditPageAtLargestText(of app: XCUIApplication) throws {
        let close = app.buttons["sharedLink.close"], bar = app.buttons["reader.nextPage"]
        let top = close.exists ? close.frame.maxY : 0
        let bottom = bar.exists ? bar.frame.minY : app.frame.maxY
        let clear = CGRect(x: 0, y: top, width: app.frame.width, height: max(0, bottom - top))
        try auditAccessibility(of: app) { issue in
            if issue.auditType == .dynamicType { return true }
            guard let element = issue.element else { return false }
            return !element.isEnabled || !clear.contains(element.frame)
        }
    }
}
