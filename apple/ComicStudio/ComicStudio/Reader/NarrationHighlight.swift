import SwiftUI

/// Read to me's mark on the artwork: an ink ring around the panel being read, where the comic says where it is. It
/// moves from panel to panel; with Reduce Motion it changes place at once. A page that is one panel has no ring.
/// `ReaderPages` applies it to every page's artwork; the player comes from the environment (`readToMeLifecycle`).
struct NarrationHighlight: ViewModifier {
    let page: PublishedBookPage

    @Environment(\.readToMeNarrator) private var narrator

    func body(content: Content) -> some View {
        content.overlay {
            if let narrator {
                NarrationRing(narrator: narrator, pageID: page.id)
            }
        }
    }
}

@MainActor
private struct NarrationRing: View {
    @ObservedObject var narrator: PublishedNarrator
    let pageID: String

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        GeometryReader { geometry in
            if let place {
                let size = geometry.size
                // Paper outside and inside the ink, so the ring shows on dark and light art alike.
                RoundedRectangle(cornerRadius: 8, style: .continuous)
                    .strokeBorder(DSColor.readerPaper, lineWidth: 6)
                    .overlay {
                        RoundedRectangle(cornerRadius: 6.5, style: .continuous)
                            .inset(by: 1.5)
                            .strokeBorder(DSColor.readerInk, lineWidth: 3)
                    }
                    .frame(width: size.width * place.width, height: size.height * place.height)
                    .offset(x: size.width * place.x, y: size.height * place.y)
                    .transition(.opacity)
            }
        }
        .animation(reduceMotion ? nil : .easeInOut(duration: 0.3), value: place)
        // The place is measured from the artwork's left edge in every language.
        .environment(\.layoutDirection, .leftToRight)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    private var place: NarrationPlace? {
        let queue = narrator.queue
        guard let line = queue.line, queue.script.pages[line.page].id == pageID,
              let place = line.place, !place.isWholePage else { return nil }
        return place
    }
}

extension View {
    /// The overlay that marks the panel Read to me is reading on `page`.
    func narrationHighlight(page: PublishedBookPage) -> some View {
        modifier(NarrationHighlight(page: page))
    }
}
