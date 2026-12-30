import XCTest

extension XCUIApplication {
    /// An item of a comic's menu. The system draws menus itself, and not every version passes an item's identifier on,
    /// so its title counts too; nothing else on these screens is a button with that title.
    @MainActor
    func comicMenuItem(_ identifier: String, named title: String) -> XCUIElement {
        buttons.matching(NSPredicate(format: "identifier == %@ OR label == %@", identifier, title)).first
    }

    /// Report this picture, which says under its title which one: some systems read both as the item's name.
    @MainActor var reportPictureItem: XCUIElement {
        buttons.matching(NSPredicate(format: "identifier == %@ OR label BEGINSWITH %@", "comic.reportPicture",
                                     "Report this picture")).first
    }
}

extension XCTestCase {
    /// Goes one step further into a cover's open menu, where Report, Hide and Block are, and gives the item asked for.
    @MainActor
    func reportOrHideItem(_ identifier: String, named title: String, in app: XCUIApplication,
                          file: StaticString = #filePath, line: UInt = #line) -> XCUIElement {
        let further = app.comicMenuItem("comic.reportOrHide", named: "Report or hide")
        XCTAssertTrue(waitUntil(further, isHittable: true), "The menu ends with Report or hide.", file: file, line: line)
        further.tap()
        let item = app.comicMenuItem(identifier, named: title)
        XCTAssertTrue(waitUntil(item, isHittable: true), "“\(title)” should be there.", file: file, line: line)
        return item
    }
}
