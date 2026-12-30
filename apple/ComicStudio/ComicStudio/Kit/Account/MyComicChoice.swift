import Foundation

/// What a comic of My comics offers on a long press (EXPERIENCE § 4.6.19). The order here is the menu's; VoiceOver's
/// actions follow it too, with the next step after Read.
public enum MyComicChoice: Sendable, CaseIterable {
    case read, open, openInNewWindow, keepOffline, shareLink, copyLink, startSharing, delete
}

extension MyComic {
    /// Whether it can be kept on the device or opened in a window of its own: both go by a public comic's link, which a
    /// private or an unlisted comic does not have here.
    public var isOutInTheOpen: Bool { link != nil }

    /// `opensWindows` where the app can have several, `mayBeDeleted` when the app may delete this comic now. Nothing is
    /// offered for one that is being deleted.
    public func choices(opensWindows: Bool, mayBeDeleted: Bool, isBeingDeleted: Bool = false) -> [MyComicChoice] {
        guard !isBeingDeleted else { return [] }
        return MyComicChoice.allCases.filter { choice in
            switch choice {
            case .read: return reading != nil
            case .open: return true
            case .openInNewWindow: return isOutInTheOpen && opensWindows
            case .keepOffline, .shareLink, .copyLink: return isOutInTheOpen
            case .startSharing: return canStartSharing
            case .delete: return mayBeDeleted
            }
        }
    }
}
