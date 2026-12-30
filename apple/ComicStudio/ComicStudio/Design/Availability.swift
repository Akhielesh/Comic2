import SwiftUI
import UIKit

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

    /// Moves the keyboard to the search field, also while the search is on already (`searchFocused`, iOS 18). On iOS 17
    /// only `searchable(isPresented:)` can, as it turns on.
    @ViewBuilder
    func dsSearchFocused(_ focus: FocusState<Bool>.Binding) -> some View {
        if #available(iOS 18.0, macCatalyst 18.0, *) {
            searchFocused(focus)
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

    /// The destination of that zoom (`navigationTransition(.zoom)`, iOS 18). When Reduce Motion is on as the screen is
    /// presented, and on iOS 17, the presentation keeps the system's own transition: no zoom. The choice holds until
    /// the screen closes; turning Reduce Motion on or off applies from the next presentation.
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

    /// Calls `action` when the person scrolls, and not when the app does (`onScrollPhaseChange`, iOS 18). On iOS 17 a
    /// finger that moves over the scroll view tells. `orTouched` also takes a finger that rests on it, which only
    /// iOS 18 knows.
    @ViewBuilder
    func dsOnScrolledByHand(orTouched: Bool = false, _ action: @escaping () -> Void) -> some View {
        if #available(iOS 18.0, macCatalyst 18.0, *) {
            onScrollPhaseChange { _, phase in
                if phase == .interacting || (orTouched && phase == .tracking) { action() }
            }
        } else {
            simultaneousGesture(DragGesture(minimumDistance: 4).onChanged { _ in action() })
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

    #if compiler(>=6.2)
    /// Moves what a screen without a navigation bar has at its top leading corner clear of the window's own controls,
    /// which iPadOS 26 draws over that corner (`containerCornerOffset`, iOS 26): past them, or below them with `.top`.
    /// `sizeToFit` also makes it smaller by as much. Nothing changes on iPhone, and before iPadOS 26.
    @ViewBuilder
    func dsClearOfWindowControls(_ edge: Edge.Set = .leading, sizeToFit: Bool = false) -> some View {
        if #available(iOS 26.0, macCatalyst 26.0, *), UIDevice.current.userInterfaceIdiom == .pad {
            containerCornerOffset(edge, sizeToFit: sizeToFit)
        } else {
            self
        }
    }
    #else
    /// Window controls over an iPad app's own screen came with iPadOS 26.
    func dsClearOfWindowControls(_ edge: Edge.Set = .leading, sizeToFit: Bool = false) -> some View {
        self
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

/// Symbols that change with the system.
enum DSSymbol {
    /// The More button in a navigation bar. iOS 26 puts a bar's buttons in glass circles of its own, where a second
    /// circle around the dots would be one too many.
    static var more: String {
        #if compiler(>=6.2)
        if #available(iOS 26.0, macCatalyst 26.0, *) { return "ellipsis" }
        #endif
        return "ellipsis.circle"
    }
}

/// Reads Reduce Motion and hands it to `ZoomDestinationBody`, which keeps the first value it is given. The structure
/// here never changes, so the presented screen keeps its identity.
private struct ZoomDestination<SourceID: Hashable>: ViewModifier {
    let sourceID: SourceID
    let namespace: Namespace.ID
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content.modifier(ZoomDestinationBody(sourceID: sourceID, namespace: namespace, zooms: !reduceMotion))
    }
}

/// A presented screen's view structure must not branch on a value that can change while it is shown, such as an
/// environment value: when the branch flips, SwiftUI rebuilds the screen and drops its state (a reader's page, edition
/// and open transcript). So whether to zoom is decided once, when the screen is first built, and kept in `@State`
/// (later initial values are ignored); the only other branch is `#available`, which cannot change at run time.
private struct ZoomDestinationBody<SourceID: Hashable>: ViewModifier {
    let sourceID: SourceID
    let namespace: Namespace.ID
    @State private var zooms: Bool

    init(sourceID: SourceID, namespace: Namespace.ID, zooms: Bool) {
        self.sourceID = sourceID
        self.namespace = namespace
        _zooms = State(initialValue: zooms)
    }

    @ViewBuilder
    func body(content: Content) -> some View {
        if #available(iOS 18.0, macCatalyst 18.0, *) {
            if zooms {
                content.navigationTransition(.zoom(sourceID: sourceID, in: namespace))
            } else {
                content
            }
        } else {
            content
        }
    }
}
