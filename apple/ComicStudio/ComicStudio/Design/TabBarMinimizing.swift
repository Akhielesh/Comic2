import SwiftUI

// D3: iOS 26 API behind both `#if compiler(>=6.2)` (Xcode 16.4's Swift 6.1 and iOS 18.5 SDK still build) and
// `#available`. scripts/lint-swift.sh refuses `tabBarMinimizeBehavior` outside Design/.

extension View {
    #if compiler(>=6.2) && !targetEnvironment(macCatalyst)
    /// R21: the tab bar shrinks while the person scrolls down only while `enabled` (the Library is shown), and keeps
    /// its full size otherwise (My comics, Search). iOS 26 on iPhone; unchanged before iOS 26. The value may change
    /// while the tab view is shown: only the behaviour changes, never the view's structure, so the tabs keep their
    /// stacks.
    @ViewBuilder
    func dsMinimizeTabBarOnScroll(_ enabled: Bool) -> some View {
        if #available(iOS 26.0, *) {
            tabBarMinimizeBehavior(enabled ? .onScrollDown : .never)
        } else {
            self
        }
    }
    #else
    /// Tab bar minimising needs the iOS 26 SDK and an iPhone; elsewhere the tab bar stays as it is.
    func dsMinimizeTabBarOnScroll(_ enabled: Bool) -> some View {
        self
    }
    #endif
}
