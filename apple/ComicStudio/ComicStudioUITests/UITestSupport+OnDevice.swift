import XCTest

/// Helpers for the comics kept on this device (OnDeviceTests).
extension XCUIApplication {
    /// The cover of the on-device comic with this id, wherever the shelf shows it (`localLibrary.comic.<UUID>`).
    @MainActor
    func onDeviceItem(_ id: String) -> XCUIElement {
        descendants(matching: .any).matching(identifier: "localLibrary.comic.\(id)").firstMatch
    }

    /// Opens the shelf that lists the comics on this device, the On device tab while it exists, otherwise My comics
    /// (its "On this iPhone" section), and scrolls until `item` can be tapped.
    @MainActor
    func openOnDeviceShelf(showing item: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        let tabBar = tabBars.firstMatch
        XCTAssertTrue(tabBar.waitForExistence(timeout: 15), "The tab bar never appeared.", file: file, line: line)
        let onDevice = tabBar.buttons["On device"]
        (onDevice.exists ? onDevice : tabBar.buttons["My comics"]).tap()
        for _ in 0..<8 {
            if item.waitForExistence(timeout: 2) && item.isHittable { return }
            swipeUp()
        }
        XCTAssertTrue(item.exists && item.isHittable, "The on-device comic is not on the shelf.", file: file, line: line)
    }
}
