import XCTest

extension XCUIApplication {
    /// Search's way to the form for a link somebody was sent: there before anything is typed.
    @MainActor var openSharedLinkRow: XCUIElement { buttons["search.openShared"] }
}

extension XCTestCase {
    /// Opens the form for a shared link through Search, and gives its field. On iPad the caller goes to Search first, as
    /// the tab there is along the top or in the sidebar (`tapWhatIsNamed`).
    @MainActor
    @discardableResult
    func openSharedLinkForm(in app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) -> XCUIElement {
        let way = app.openSharedLinkRow
        // On the tab that shows already, a tap would go to the field.
        if !way.exists {
            let search = app.tab("Search")
            XCTAssertTrue(search.waitToExist(timeout: 15), file: file, line: line)
            show(search, file: file, line: line)
        }
        // At the largest text sizes the last searches stand above it.
        comeDown(to: way, in: app, file: file, line: line)
        way.tap()
        let field = app.textFields["sharedLink.input"]
        XCTAssertTrue(field.waitToExist(timeout: 15), "The row opens the form.", file: file, line: line)
        return field
    }
}
