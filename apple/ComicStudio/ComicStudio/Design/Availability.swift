import SwiftUI

// D3: the deployment target is iOS 17. APIs from iOS 18 and iOS 26 are used only through these wrappers, each with an
// iOS 17 fallback; iOS 26 ones are also behind `#if compiler(>=6.2)`, so Xcode 16.4 (Swift 6.1, iOS 18.5 SDK) still
// builds. scripts/lint-swift.sh refuses the wrapped symbols outside Design/.

extension View {
    /// A form-sized sheet on iPad (`presentationSizing(.form)`, iOS 18); the system's sheet size on iOS 17.
    @ViewBuilder
    func dsFormSheetSizing() -> some View {
        if #available(iOS 18.0, macCatalyst 18.0, *) {
            presentationSizing(.form)
        } else {
            self
        }
    }

    /// Marks the view a zoom starts from, such as a cover (`matchedTransitionSource`, iOS 18; nothing on iOS 17).
    @ViewBuilder
    func dsZoomSource(id: some Hashable, in namespace: Namespace.ID) -> some View {
        if #available(iOS 18.0, macCatalyst 18.0, *) {
            matchedTransitionSource(id: id, in: namespace)
        } else {
            self
        }
    }

    /// The destination of that zoom (`navigationTransition(.zoom)`, iOS 18). With Reduce Motion, and on iOS 17, the
    /// presentation keeps the system's own transition: no zoom.
    func dsZoomTransition(sourceID: some Hashable, in namespace: Namespace.ID) -> some View {
        modifier(ZoomDestination(sourceID: sourceID, namespace: namespace))
    }

    /// Keeps `id` on the item at the top of a lazy scroll view and scrolls there when it changes (R27 restoration,
    /// scrolling to the top on reselect). iOS 17's `scrollPosition(id:anchor:)`; mark the stack `scrollTargetLayout()`.
    func dsScrollPosition<ID: Hashable>(id: Binding<ID?>, anchor: UnitPoint? = .top) -> some View {
        scrollPosition(id: id, anchor: anchor)
    }

    /// Calls `action` with whether the content has moved past the top of the scroll view, from the scroll geometry
    /// (`onScrollGeometryChange`, iOS 18). iOS 17 never calls it.
    @ViewBuilder
    func dsOnScrolledPastTop(_ action: @escaping (Bool) -> Void) -> some View {
        if #available(iOS 18.0, macCatalyst 18.0, *) {
            onScrollGeometryChange(for: Bool.self) { geometry in
                geometry.contentOffset.y + geometry.contentInsets.top > 1
            } action: { _, isPastTop in
                action(isPastTop)
            }
        } else {
            self
        }
    }

    #if compiler(>=6.2)
    /// The floating glass button style (`.glass`, iOS 26); bordered before iOS 26.
    @ViewBuilder
    func dsGlassButtonStyle() -> some View {
        if #available(iOS 26.0, macCatalyst 26.0, *) {
            buttonStyle(.glass)
        } else {
            buttonStyle(.bordered)
        }
    }
    #else
    /// The glass button style needs the iOS 26 SDK; with an older SDK the button is bordered.
    func dsGlassButtonStyle() -> some View {
        buttonStyle(.bordered)
    }
    #endif

    #if compiler(>=6.2) && !targetEnvironment(macCatalyst)
    /// The tab bar shrinks while the person scrolls down (iOS 26, iPhone); unchanged before iOS 26.
    @ViewBuilder
    func dsMinimizeTabBarOnScroll() -> some View {
        if #available(iOS 26.0, *) {
            tabBarMinimizeBehavior(.onScrollDown)
        } else {
            self
        }
    }
    #else
    /// Tab bar minimising needs the iOS 26 SDK and an iPhone; elsewhere the tab bar stays as it is.
    func dsMinimizeTabBarOnScroll() -> some View {
        self
    }
    #endif
}

private struct ZoomDestination<SourceID: Hashable>: ViewModifier {
    let sourceID: SourceID
    let namespace: Namespace.ID
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @ViewBuilder
    func body(content: Content) -> some View {
        if #available(iOS 18.0, macCatalyst 18.0, *) {
            if reduceMotion {
                content
            } else {
                content.navigationTransition(.zoom(sourceID: sourceID, in: namespace))
            }
        } else {
            content
        }
    }
}
