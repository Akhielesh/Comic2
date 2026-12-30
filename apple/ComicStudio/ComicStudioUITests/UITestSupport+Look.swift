import XCTest

/// Light and dark for a test, through the app's own seam (`Platform/UITestLook.swift`): on the iOS 27 simulator
/// `XCUIDevice.appearance` changes nothing.
enum UITestLook: String {
    case light, dark

    /// What to launch the app with, for it to have this look.
    var environment: [String: String] { ["COMIC_UI_TEST_LOOK": rawValue] }

    /// Gives the app this look while it is open.
    func turnOn() {
        let name = "ai.dreamstreamstudio.comicstudio.look." + rawValue
        CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(),
                                             CFNotificationName(name as CFString), nil, nil, true)
    }
}

extension [String: String] {
    /// The same launch environment, in the dark.
    var inTheDark: [String: String] { merging(UITestLook.dark.environment) { _, new in new } }
}

extension XCTestCase {
    /// Whether `app` is dark on the screen: next to nothing of it is the white of the light pages. In the dark only words
    /// and the one filled button are that bright.
    @MainActor
    func isDark(_ app: XCUIApplication) -> Bool {
        comesTrue(within: 15) { self.share(of: app) { $0 > 235 && $1 > 235 && $2 > 235 } < 0.2 }
    }
}
