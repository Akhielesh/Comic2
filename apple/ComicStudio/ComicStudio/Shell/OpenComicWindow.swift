import SwiftUI

/// Open in New Window (EXPERIENCE § 2.10): a second window of the app, with a public comic in its reader. The window has
/// the whole shell behind the comic, so closing the reader leaves that window's own Library, and New comic, Account and
/// links work there as in any other. The value is nil where the system shows one window for each app, as on iPhone:
/// nothing is offered there.
@propertyWrapper
struct OpenComicWindow: DynamicProperty {
    static let title = "Open in New Window"
    static let symbol = "macwindow.badge.plus"

    @Environment(\.openWindow) private var openWindow
    @Environment(\.supportsMultipleWindows) private var hasSeveralWindows

    init() {}

    @MainActor var wrappedValue: (@MainActor (LibraryComic) -> Void)? {
        guard hasSeveralWindows else { return nil }
        let openWindow = openWindow
        return { comic in
            guard let window = ComicWindow(comic: comic.link) else { return }
            LibraryStore.shared.opened(comic)
            openWindow(value: window)
        }
    }

    /// The same for a public comic's link, as a card of My comics has it.
    @MainActor var projectedValue: (@MainActor (URL) -> Void)? {
        guard hasSeveralWindows else { return nil }
        let openWindow = openWindow
        return { link in
            if let window = ComicWindow(comic: link) { openWindow(value: window) }
        }
    }
}
