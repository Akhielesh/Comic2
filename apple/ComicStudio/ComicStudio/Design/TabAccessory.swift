import SwiftUI
import UIKit

// D3: iOS 26 API behind both `#if compiler` and `#available`. The accessory that can be switched on and off came with
// iOS 26.1 (Xcode 26.1, Swift 6.2.1); one that is always there would leave an empty capsule over the tab bar. Before
// that, and on a Mac, the same line is a bar of the app's own inside each tab. scripts/lint-swift.sh refuses
// `tabViewBottomAccessory` outside Design/.

extension View {
    #if compiler(>=6.2.1) && !targetEnvironment(macCatalyst)
    /// One line over the tab bar of this `TabView`, in the system's own glass, beside the tab bar once that has shrunk.
    /// The value may change while the tabs are shown: the view's structure stays, so the tabs keep their stacks.
    @ViewBuilder
    func dsTabAccessory(isShown: Bool, @ViewBuilder content: () -> some View) -> some View {
        if #available(iOS 26.1, *) {
            tabViewBottomAccessory(isEnabled: isShown, content: content)
        } else {
            self
        }
    }

    /// The same line where the system has no such accessory: put this on what each tab holds.
    @ViewBuilder
    func dsTabAccessoryBar(isShown: Bool, @ViewBuilder content: () -> some View) -> some View {
        if #available(iOS 26.1, *) {
            self
        } else {
            modifier(TabAccessoryBar(isShown: isShown, bar: content()))
        }
    }
    #else
    /// The system's accessory needs the iOS 26.1 SDK and an iPhone or iPad; elsewhere `dsTabAccessoryBar` has the line.
    func dsTabAccessory(isShown: Bool, @ViewBuilder content: () -> some View) -> some View {
        self
    }

    /// The line over the tab bar as a bar of the app's own: put this on what each tab holds.
    func dsTabAccessoryBar(isShown: Bool, @ViewBuilder content: () -> some View) -> some View {
        modifier(TabAccessoryBar(isShown: isShown, bar: content()))
    }
    #endif
}

/// Under what the tab holds, never over it, so nothing is covered and each screen's own scrolling ends above it. A
/// safe-area inset would not do: it does not reach the screens inside a `NavigationStack`. The bar's paper goes on under
/// the tab bar, so the two read as one. It steps aside for the keyboard, which would push it up over the results.
private struct TabAccessoryBar<Bar: View>: ViewModifier {
    let isShown: Bool
    let bar: Bar
    @State private var hasKeyboard = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        VStack(spacing: 0) {
            content
            if isShown && !hasKeyboard {
                bar
                    .background { DSColor.paperRaised.ignoresSafeArea(edges: .bottom) }
                    .overlay(alignment: .top) { DSColor.ink.opacity(0.12).frame(height: 1) }
                    .transition(.opacity)
            }
        }
        .animation(reduceMotion ? nil : .default, value: isShown)
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in
            hasKeyboard = true
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
            hasKeyboard = false
        }
    }
}
