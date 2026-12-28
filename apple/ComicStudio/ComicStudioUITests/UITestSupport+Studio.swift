import XCTest

extension XCUIApplication {
    /// Opens the Studio workspace on the studio's own start, with the Library's Create comic.
    @MainActor
    func openStudioWorkspace(file: StaticString = #filePath, line: UInt = #line) {
        let library = tabBars.buttons["Library"]
        XCTAssertTrue(library.waitForExistence(timeout: 15), "The app did not show its tabs.", file: file, line: line)
        library.tap()
        let create = buttons["library.create"]
        XCTAssertTrue(create.waitForExistence(timeout: 15), "The Library offers Create comic.", file: file, line: line)
        create.tap()
    }
}
