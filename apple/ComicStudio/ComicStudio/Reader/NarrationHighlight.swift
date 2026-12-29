import SwiftUI
import UIKit

/// Read to me's mark on the artwork: an ink ring around the panel being read, where the comic says where it is. It
/// moves from panel to panel, and a page longer than the screen scrolls along with it; with Reduce Motion the ring
/// changes place at once and the page never moves. A page that is one panel has no ring.
/// `ReaderPages` applies it to every page's artwork; the player comes from the environment (`readToMeLifecycle`).
struct NarrationHighlight: ViewModifier {
    let page: PublishedBookPage
    /// What covers the top and the bottom of the screen.
    let covered: EdgeInsets

    @Environment(\.readToMeNarrator) private var narrator

    func body(content: Content) -> some View {
        content.overlay {
            if let narrator {
                NarrationRing(narrator: narrator, pageID: page.id, covered: covered)
            }
        }
    }
}

@MainActor
private struct NarrationRing: View {
    @ObservedObject var narrator: PublishedNarrator
    let pageID: String
    let covered: EdgeInsets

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
        .background { PanelFollower(place: reduceMotion ? nil : place, covered: covered) }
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

/// Scrolls the page to the panel being read. It lies behind the ring, as large as the artwork, and finds the leaf's
/// scroll view around itself.
private struct PanelFollower: UIViewRepresentable {
    let place: NarrationPlace?
    let covered: EdgeInsets

    func makeUIView(context: Context) -> PanelFollowerView {
        PanelFollowerView()
    }

    func updateUIView(_ view: PanelFollowerView, context: Context) {
        view.covered = covered
        view.place = place
    }
}

private final class PanelFollowerView: UIView {
    var covered = EdgeInsets()
    /// A new panel moves the page once. Where the person scrolls after that, it stays until the next panel.
    var place: NarrationPlace? {
        didSet {
            guard place != oldValue else { return }
            isDue = place != nil
            follow()
        }
    }
    private var isDue = false

    override func layoutSubviews() {
        super.layoutSubviews()
        follow()
    }

    private func follow() {
        guard isDue else { return }
        // Once this update is over: the page may still be growing to its size, and nothing scrolls during one.
        DispatchQueue.main.async { [weak self] in self?.scrollToPanel() }
    }

    private func scrollToPanel() {
        guard isDue, let place, window != nil, bounds.height > 0, let scroll = enclosingScrollView else { return }
        isDue = false
        // A page the person has zoomed or is moving is theirs.
        guard scroll.zoomScale == 1, !scroll.isTracking, !scroll.isDecelerating else { return }
        let panel = convert(CGRect(x: 0, y: bounds.height * place.y, width: bounds.width,
                                   height: bounds.height * place.height), to: scroll)
        guard let y = PanelScroll.offset(panel: Double(panel.minY)...Double(panel.maxY),
                                         current: Double(scroll.contentOffset.y), screen: Double(scroll.bounds.height),
                                         above: Double(covered.top), below: Double(covered.bottom),
                                         page: Double(scroll.contentSize.height)) else { return }
        scroll.setContentOffset(CGPoint(x: scroll.contentOffset.x, y: y), animated: true)
    }

    private var enclosingScrollView: UIScrollView? {
        var view = superview
        while let current = view, !(current is UIScrollView) { view = current.superview }
        return view as? UIScrollView
    }
}

extension View {
    /// The overlay that marks the panel Read to me is reading on `page`.
    func narrationHighlight(page: PublishedBookPage, covered: EdgeInsets) -> some View {
        modifier(NarrationHighlight(page: page, covered: covered))
    }
}
