import XCTest

extension XCTestCase {
    @MainActor
    func attachDesignScreenshot(_ app: XCUIApplication, named name: String) {
        // The app's own picture is cut off when an iPad lies on its side; the screen's is whole.
        let isOnItsSide = app.frame.width > app.frame.height
        let picture = isOnItsSide ? XCUIScreen.main.screenshot() : app.screenshot()
        let attachment = XCTAttachment(data: picture.pngRepresentation, uniformTypeIdentifier: "public.png")
        attachment.name = "design-" + name + ".png"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
