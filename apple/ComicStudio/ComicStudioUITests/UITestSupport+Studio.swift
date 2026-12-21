import XCTest

extension XCUIApplication {
    /// Opens the Studio workspace from the tabs: the Studio tab while it exists; once the shell opens the workspace over
    /// the tabs instead (P2a), the Library's Create comic (or New comic), which opens it on the studio's own start.
    @MainActor
    func openStudioWorkspace(file: StaticString = #filePath, line: UInt = #line) {
        let library = tabBars.buttons["Library"]
        XCTAssertTrue(library.waitForExistence(timeout: 15), "The app did not show its tabs.", file: file, line: line)
        let studioTab = tabBars.buttons["Studio"]
        if studioTab.exists {
            studioTab.tap()
            return
        }
        library.tap()
        for name in ["library.create", "Create comic", "New comic"] {
            let create = buttons[name].firstMatch
            if create.waitForExistence(timeout: 3) {
                create.tap()
                return
            }
        }
        XCTFail("Neither a Studio tab nor the Library's Create comic opens the workspace.", file: file, line: line)
    }
}
