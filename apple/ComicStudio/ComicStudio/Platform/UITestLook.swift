#if DEBUG && targetEnvironment(simulator)
import UIKit

/// The look a UI test asks for. On the iOS 27 simulator XCTest's own way, `XCUIDevice.appearance`, changes nothing, so a
/// Debug simulator build launched with `COMIC_UI_TEST_LOOK` (`light` or `dark`) gives every window that look, and with it
/// all that follows the device: sheets, bars and web pages. A test that posts `ai.dreamstreamstudio.comicstudio.look.dark`
/// or `….light` to the simulator (`ComicStudioUITests/UITestSupport+Look.swift`) changes it while the app is open, as an
/// evening does. The `release` check asserts that no `COMIC_UI_TEST_` key is in the Release binary.
@MainActor
enum UITestLook {
    private static var style = UIUserInterfaceStyle.unspecified
    private static let news = "ai.dreamstreamstudio.comicstudio.look."

    /// Called before the first window.
    static func start() {
        guard let name = ProcessInfo.processInfo.environment["COMIC_UI_TEST_LOOK"] else { return }
        style = name == "dark" ? .dark : .light
        NotificationCenter.default.addObserver(forName: UIWindow.didBecomeVisibleNotification, object: nil, queue: nil) { note in
            MainActor.assumeIsolated { (note.object as? UIWindow)?.overrideUserInterfaceStyle = style }
        }
        for name in ["light", "dark"] {
            CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(), nil, { _, _, name, _, _ in
                let isDark = name.map { ($0.rawValue as String).hasSuffix(".dark") } ?? false
                Task { @MainActor in UITestLook.change(to: isDark ? .dark : .light) }
            }, (news + name) as CFString, nil, .deliverImmediately)
        }
    }

    private static func change(to other: UIUserInterfaceStyle) {
        style = other
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            scene.windows.forEach { $0.overrideUserInterfaceStyle = other }
        }
    }
}
#endif
