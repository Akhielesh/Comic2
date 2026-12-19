import SwiftUI

/// Read to Me's mark on the artwork while a page is read aloud (R60: an ink ring on the spoken balloon, eased between
/// panels, a plain ring under Reduce Motion). `ReaderPages` applies it to every page's artwork. It draws nothing yet:
/// the narrator does not report the line it is speaking.
struct NarrationHighlight: ViewModifier {
    let narrator: PublishedNarrator
    let page: PublishedBookPage

    func body(content: Content) -> some View {
        content
    }
}

extension View {
    /// The overlay that marks the line `narrator` is reading on `page`.
    func narrationHighlight(_ narrator: PublishedNarrator, page: PublishedBookPage) -> some View {
        modifier(NarrationHighlight(narrator: narrator, page: page))
    }
}
