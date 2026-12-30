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
