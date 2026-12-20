import Foundation

/// R21 and EXPERIENCE § 2.2: what a tap on a tab does, in the system's order. Tapping another tab selects it. Tapping
/// the selected tab pops its stack to the root; tapping it again at the root scrolls the root to the top. Tabs are
/// never hidden or disabled, and each keeps its own stack, so the decision needs only the tab tapped, the tab shown and
/// how deep the tapped tab's stack is.
public enum TabReselect {
    public enum Action<Section: Hashable>: Hashable {
        /// Show the tapped tab as it was left: its stack and scroll position are kept.
        case select(Section)
        /// The tapped tab was already shown with screens pushed: go back to its root.
        case popToRoot(Section)
        /// The tapped tab was already shown at its root: scroll the root to the top.
        case scrollToTop(Section)
    }

    /// `depth` is the number of screens pushed on the tapped tab's stack (0 at the root). A negative depth counts as 0.
    public static func action<Section: Hashable>(tapped: Section, selected: Section, depth: Int) -> Action<Section> {
        guard tapped == selected else { return .select(tapped) }
        return depth > 0 ? .popToRoot(tapped) : .scrollToTop(tapped)
    }
}
