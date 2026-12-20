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

    /// Waits until `element` can, or can no longer, be tapped: a sheet uncovers it or covers it. Existence is checked
    /// first, so an element a sheet hides from the accessibility tree counts as covered.
    @MainActor
    func waitForHittability(of element: XCUIElement, toBe hittable: Bool, timeout: TimeInterval = 10) -> Bool {
        let predicate = NSPredicate(format: hittable ? "exists == true AND hittable == true"
                                                     : "exists == false OR hittable == false")
        let expectation = XCTNSPredicateExpectation(predicate: predicate, object: element)
        return XCTWaiter().wait(for: [expectation], timeout: timeout) == .completed
    }
}
