import SwiftUI
import UIKit

/// What a quick action or an App Shortcut asked for. It can arrive before there is a window, so it is kept until the
/// window the person is using takes it; the newest one wins.
@MainActor
@Observable
final class WaysIn {
    static let shared = WaysIn()

    enum Ask: Equatable {
        /// `namesComic` when it was chosen on the Home Screen, where Continue reading shows the comic's title.
        case way(WayIn, namesComic: Bool)
        /// A comic chosen by its name, in Siri or Shortcuts.
        case comic(FoundComic, aloud: Bool)
    }

    private(set) var asked: Ask?

    func ask(_ way: WayIn, namesComic: Bool = false) {
        asked = .way(way, namesComic: namesComic)
    }

    func ask(for comic: FoundComic, aloud: Bool) {
        asked = .comic(comic, aloud: aloud)
    }

    /// False when the Home Screen's item is not one of ours.
    @discardableResult
    func ask(quickAction name: String) -> Bool {
        guard let way = WayIn(quickAction: name) else { return false }
        ask(way, namesComic: true)
        return true
    }

    /// Takes what was asked for, once, in whichever window comes first.
    func take() -> Ask? {
        defer { asked = nil }
        return asked
    }
}

extension View {
    /// Answers what quick actions and App Shortcuts ask for while this window is the one in use, and keeps the Home
    /// Screen's quick actions up to date as the person comes and goes. With windows side by side, the one that is showing
    /// the comic already answers.
    func answersWaysIn(isShowing: @escaping @MainActor (WaysIn.Ask) -> Bool,
                       _ answer: @escaping @MainActor (WaysIn.Ask) -> Void) -> some View {
        modifier(WaysInAnswer(isShowing: isShowing, answer: answer))
    }
}

private struct WaysInAnswer: ViewModifier {
    let isShowing: @MainActor (WaysIn.Ask) -> Bool
    let answer: @MainActor (WaysIn.Ask) -> Void
    @State private var waysIn = WaysIn.shared
    @Environment(\.scenePhase) private var scenePhase

    func body(content: Content) -> some View {
        content
            .onChange(of: scenePhase == .active ? waysIn.asked : nil, initial: true) { _, asked in
                guard let asked else { return }
                guard UIApplication.shared.connectedScenes.count > 1, !isShowing(asked) else { return take() }
                Task {
                    try? await Task.sleep(for: .milliseconds(300))
                    take()
                }
            }
            .onChange(of: scenePhase, initial: true) { _, phase in
                if phase != .inactive { HomeScreenActions.refresh() }
            }
    }

    private func take() {
        if let ask = waysIn.take() { answer(ask) }
    }
}

/// The quick actions on a long press of the app's icon: Continue reading with the comic's name, New comic and Search.
@MainActor
enum HomeScreenActions {
    /// After reading, and after the reading history is cleared, so the icon never offers a comic that is gone.
    static func refresh() {
        let store = LibraryStore.shared
        store.noteReading()
        let next = store.reading.unfinished(in: store.catalog, now: Date()).first
        UIApplication.shared.shortcutItems = WayIn.quickActions(hasUnfinished: next != nil).map { way in
            UIApplicationShortcutItem(
                type: way.quickAction, localizedTitle: title(of: way),
                localizedSubtitle: way == .continueReading ? next?.comic.title : nil,
                icon: UIApplicationShortcutIcon(systemImageName: symbol(of: way)), userInfo: nil
            )
        }
    }

    private static func title(of way: WayIn) -> String {
        switch way {
        case .continueReading: return "Continue reading"
        case .newComic: return "New comic"
        case .search: return "Search"
        case .library: return "Open the Library"
        case .readToMe: return "Read to me"
        }
    }

    private static func symbol(of way: WayIn) -> String {
        switch way {
        case .continueReading: return "book"
        case .newComic: return "plus"
        case .search: return "magnifyingglass"
        case .library: return "books.vertical"
        case .readToMe: return "speaker.wave.2"
        }
    }
}

/// UIKit gives a quick action to delegates only: to the app's with a new window, to the window's own when a kept one comes
/// back or the app is already running. SwiftUI goes on managing the windows.
final class ComicStudioAppDelegate: NSObject, UIApplicationDelegate {
    /// The system can make the app ready before the device is first unlocked. By now it may be, and the first screen
    /// should know who is signed in.
    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        AccountSession.shared.start()
        return true
    }

    func applicationProtectedDataDidBecomeAvailable(_ application: UIApplication) {
        AccountSession.shared.start()
    }

    func application(_ application: UIApplication, configurationForConnecting connectingSceneSession: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        if let item = options.shortcutItem {
            WaysIn.shared.ask(quickAction: item.type)
        }
        let configuration = UISceneConfiguration(name: nil, sessionRole: connectingSceneSession.role)
        if connectingSceneSession.role == .windowApplication {
            configuration.delegateClass = QuickActionSceneDelegate.self
        }
        return configuration
    }
}

final class QuickActionSceneDelegate: NSObject, UIWindowSceneDelegate {
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        if let window = scene as? UIWindowScene { LibraryFirstPictures.start(in: window) }
        if let item = connectionOptions.shortcutItem {
            // The same request the app's delegate may have passed on already; it is answered once.
            WaysIn.shared.ask(quickAction: item.type)
        }
    }

    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem,
                     completionHandler: @escaping (Bool) -> Void) {
        completionHandler(WaysIn.shared.ask(quickAction: shortcutItem.type))
    }
}
