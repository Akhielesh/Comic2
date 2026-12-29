import CoreGraphics
import XCTest

/// Helpers for the comics kept on this device (OnDeviceTests).
extension XCUIApplication {
    /// The cover of the on-device comic with this id, a button on the shelf (`localLibrary.comic.<UUID>`). It is found
    /// from one snapshot of the screen: a first-match search asks the app element by element, which on a busy CI
    /// simulator ran past its 60-second limit just after a relaunch, before it reached the cover.
    @MainActor
    func onDeviceItem(_ id: String) -> XCUIElement {
        buttons["localLibrary.comic.\(id)"]
    }

    /// Opens the shelf that lists the comics on this device, the On device tab while it exists, otherwise My comics
    /// (its "On this iPhone" section), and scrolls until `item` can be tapped. Slow swipes carry no momentum, so none
    /// carries it past the screen, and off the screen it is not asked whether it can be tapped (see waitUntil).
    @MainActor
    func openOnDeviceShelf(showing item: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        let tabBar = tabBars.first
        XCTAssertTrue(tabBar.waitToExist(timeout: 15), "The tab bar never appeared.", file: file, line: line)
        let onDevice = tabBar.buttons["On device"]
        (onDevice.exists ? onDevice : tabBar.buttons["My comics"]).tap()
        for _ in 0..<8 {
            if item.waitToExist(timeout: 2) && !item.frame.isEmpty && frame.intersects(item.frame) && item.isHittable {
                return
            }
            swipeUp(velocity: .slow)
        }
        XCTAssertTrue(item.exists && item.isHittable, "The on-device comic is not on the shelf.", file: file, line: line)
    }

    /// Runs the system accessibility audit on the on-device screen now shown (M1 plan § 3.1). Skipped are issues on
    /// controls the system draws, because the app cannot change how they look, size or scale, and one of the app's own:
    /// - the tab bar, which iOS 26 also floats over the content;
    /// - the navigation bar with its title and back button, and the search field `.searchable` draws;
    /// - the segmented control, whose `UISegmentedControl` does not grow with Dynamic Type;
    /// - a confirmation dialog or alert, drawn by UIKit around the app's words. `dialog` names the dialog's own
    ///   buttons and texts, since its container type changes between iOS releases; while it is up, text detection's
    ///   reports with no element (the dimmed screen behind it) are skipped too;
    /// - the Dynamic Type of the name My comics has over it, which stops growing before the text under it does, as the
    ///   system's own titles do; `ShellAccessibilityTests` checks its growth at the largest size;
    /// - the contrast of a disabled control (the reader's Next on its last page), which the system dims on purpose
    ///   and contrast rules exempt as inactive. Every other issue on it still fails.
    @MainActor
    func auditOnDeviceScreen(dialog: [XCUIElement] = []) throws {
        let systemControls = [tabBars, navigationBars, searchFields, segmentedControls, sheets, alerts]
            .flatMap { $0.allElementsBoundByIndex }
        var systemAreas = systemControls.filter { $0.exists }.map { $0.frame }
        let dialogArea = dialog.filter { $0.exists }.map { $0.frame }.reduce(CGRect.null) { $0.union($1) }
        if !dialogArea.isNull { systemAreas.append(dialogArea) }
        try performAccessibilityAudit { issue in
            guard let element = issue.element, element.exists else {
                // With a dialog up, the system dims the screen behind it and takes that screen out of accessibility,
                // but its words still show, so text detection reports them with no element. Only that case passes;
                // any other issue without an element still fails.
                return !dialog.isEmpty && issue.auditType == .elementDetection
            }
            if issue.auditType == .contrast && !element.isEnabled { return true }
            if issue.auditType == .dynamicType && element.identifier == "myComics.masthead" { return true }
            let frame = element.frame
            return systemAreas.contains { $0.contains(frame) }
        }
    }
}
