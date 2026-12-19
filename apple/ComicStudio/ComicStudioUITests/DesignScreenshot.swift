import XCTest

extension XCTestCase {
    @MainActor
    func attachDesignScreenshot(_ app: XCUIApplication, named name: String) {
        let attachment = XCTAttachment(data: app.screenshot().pngRepresentation, uniformTypeIdentifier: "public.png")
        attachment.name = "design-" + name + ".png"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
