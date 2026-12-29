import SwiftUI

/// What a window brings back of its screens after the system ended the app (R27, EXPERIENCE § 2.8). A UI test starts
/// from its own launch, never from where an earlier test left the window.
enum WindowRestoration {
    static var isOn: Bool {
        #if DEBUG && targetEnvironment(simulator)
        return !DebugLaunchRoute.isUITestLaunch
        #else
        return true
        #endif
    }
}

/// Keeps which item is at the top of a scrolling list, and brings a window that comes back to it, without moving
/// anything in front of the person. An item that is gone leaves the list at its top. Mark the list's stack
/// `scrollTargetLayout()`.
struct KeptPlace<Item: Codable & Hashable>: ViewModifier {
    @Binding private var top: Item?
    private let first: Item?
    private let owner: String
    private let isReady: Bool
    private let isThere: (Item) -> Bool
    @SceneStorage private var saved: String
    @State private var isBack = false

    /// `top` is nil while the list is at its own top: with `first`, the first item, there. So what is new above it shows
    /// instead of waiting out of sight. `owner` is whose list it is, "" for one that is everybody's, and `isReady` turns
    /// true once its items are on screen.
    init(_ key: String, top: Binding<Item?>, first: Item? = nil, owner: String = "", isReady: Bool,
         isThere: @escaping (Item) -> Bool = { _ in true }) {
        _saved = SceneStorage(wrappedValue: "", key)
        _top = top
        self.first = first
        self.owner = owner
        self.isReady = isReady
        self.isThere = isThere
    }

    func body(content: Content) -> some View {
        content
            .dsScrollPosition(id: Binding(get: { top }, set: { item in
                let place = item == first ? nil : item
                if place != top { top = place }
            }))
            .onChange(of: isReady, initial: true) { _, isReady in
                if isReady { comeBack() }
            }
            .onChange(of: top) { _, top in
                if isBack { saved = ListPlace.saved(top, for: owner) }
            }
            // Signed out, or somebody else: the place in the last person's list goes with them.
            .onChange(of: owner) { _, _ in
                guard isBack else { return }
                top = nil
                saved = ""
            }
    }

    private func comeBack() {
        guard !isBack else { return }
        isBack = true
        guard WindowRestoration.isOn, let item = ListPlace<Item>.item(from: saved, for: owner), isThere(item) else {
            return
        }
        var quietly = Transaction()
        quietly.disablesAnimations = true
        withTransaction(quietly) { top = item }
    }
}
