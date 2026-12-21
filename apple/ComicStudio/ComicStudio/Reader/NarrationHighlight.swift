import SwiftUI

/// Read to Me's mark on the artwork while a page is read aloud (R60: an ink ring on the spoken balloon, eased between
/// panels, a plain ring under Reduce Motion). `ReaderPages` applies it to every page's artwork; the player comes from
/// the environment (`readToMeLifecycle` sets it). It draws nothing yet: the narrator does not report the line it is
/// speaking.
struct NarrationHighlight: ViewModifier {
    let page: PublishedBookPage

    @Environment(\.readToMeNarrator) private var narrator

    func body(content: Content) -> some View {
        content
    }
}

extension View {
    /// The overlay that marks the line Read to Me is reading on `page`.
    func narrationHighlight(page: PublishedBookPage) -> some View {
        modifier(NarrationHighlight(page: page))
    }
}
