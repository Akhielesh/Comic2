import Foundation

/// `nav.state`: what the Studio's own Back would do now.
public struct StudioNavState: Sendable, Equatable {
    public let canGoBack: Bool
    public let modalOpen: Bool

    public init(canGoBack: Bool, modalOpen: Bool) {
        self.canGoBack = canGoBack
        self.modalOpen = modalOpen
    }

    /// Nothing open and nothing to go back to.
    public var isAtRoot: Bool { !canGoBack && !modalOpen }
}

/// Native Back over the Studio (docs/ios/README.md § 3.3): an edge swipe or VoiceOver's escape gesture.
public enum StudioBack {
    public enum Step: Sendable, Equatable {
        /// Run `window.dsStudio.back()` and do what it answers.
        case askStudio
        case closeWorkspace
        /// The Studio has not said where it stands (an older Studio, a page still loading): Close is there instead.
        case ignore
    }

    /// `isOpening`: another place is on its way, and the page that sent `state` is hidden. Nobody would see what it does,
    /// so Back leaves the workspace. So it does when the page has failed to load, and the app's own words are there instead.
    public static func step(_ state: StudioNavState?, isOpening: Bool = false, hasFailed: Bool = false) -> Step {
        if isOpening || hasFailed { return .closeWorkspace }
        guard let state else { return .ignore }
        return state.isAtRoot ? .closeWorkspace : .askStudio
    }

    /// Whether the Studio's answer closes the workspace: only `root`. `consumed` did its work, `busy` ignores the
    /// gesture, and anything else is no answer.
    public static func closesWorkspace(after reply: Any?) -> Bool {
        (reply as? [String: Any])?["status"] as? String == "root"
    }
}
