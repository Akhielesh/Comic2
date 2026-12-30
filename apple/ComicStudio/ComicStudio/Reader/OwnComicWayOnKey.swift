import SwiftUI

/// The way on from the last page of the person's own comic: `OwnReaderLayer` sets it, and the End card shows it.
///
/// The End card stands in a view of UIKit's, which takes the whole environment anew each time the reader draws. So two
/// of these are the same when they say the same, whatever closure they bring: that one is told where to go, and an
/// earlier one does no less.
struct OwnComicOnward: Equatable {
    let way: OwnComicWayOn
    /// Opens the place of `way`; nil only closes the reader.
    let open: @MainActor (StudioPath?) -> Void

    static func == (one: OwnComicOnward, other: OwnComicOnward) -> Bool { one.way == other.way }
}

private struct OwnComicOnwardKey: EnvironmentKey {
    static var defaultValue: OwnComicOnward? { nil }
}

extension EnvironmentValues {
    /// Nil where the comic is not in the person's account: its End card can only be read again or closed.
    var ownComicOnward: OwnComicOnward? {
        get { self[OwnComicOnwardKey.self] }
        set { self[OwnComicOnwardKey.self] = newValue }
    }
}
