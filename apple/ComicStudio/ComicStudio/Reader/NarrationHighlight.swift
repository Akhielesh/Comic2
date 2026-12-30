import SwiftUI
import UIKit

/// Read to me's mark on the artwork: an ink ring around the balloon being spoken, or around its panel where the picture
/// does not say where the balloon is. The view goes with it: closer to the panel on a page shown whole, from balloon to
/// balloon along a page longer than the screen. With Reduce Motion the ring changes place at once, a page shown whole
/// never moves, and a longer one goes on at once (`PanelFollowing.leads`).
/// `ReaderPageArt` applies it to every page's artwork; the player comes from the environment (`readToMeLifecycle`).
struct NarrationHighlight: ViewModifier {
    let page: PublishedBookPage
    /// Where the page's panels and balloons are on this artwork.
    let places: SheetPlaces
    /// What covers the top and the bottom of the screen while the bars show.
    let covered: EdgeInsets
    /// Whether the page is shown whole and may come closer to a panel: not where its words are set outside its art.
    let canZoom: Bool
    /// The panel VoiceOver has asked for, which goes before the one being read.
    let askedFor: NarrationPlace?

    @Environment(\.readToMeNarrator) private var narrator

    func body(content: Content) -> some View {
        content.overlay {
            if let narrator {
                NarrationRing(narrator: narrator, pageID: page.id, places: places, covered: covered, canZoom: canZoom,
                              askedFor: askedFor)
            }
        }
    }
}

@MainActor
private struct NarrationRing: View {
    @ObservedObject var narrator: PublishedNarrator
    let pageID: String
    let places: SheetPlaces
    let covered: EdgeInsets
    let canZoom: Bool
    let askedFor: NarrationPlace?

    /// How close the view has come, so the ring is not drawn thicker for it.
    @State private var leafScale: CGFloat = 1
    @AppStorage(ReadToMePreferences.followsPanelsKey) private var followsPanels = true
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.accessibilityVoiceOverEnabled) private var voiceOver

    var body: some View {
        GeometryReader { geometry in
            if let frame = frame(on: geometry.size) {
                // Paper outside and inside the ink, so the ring shows on dark and light art alike.
                RoundedRectangle(cornerRadius: 8 / leafScale, style: .continuous)
                    .strokeBorder(DSColor.readerPaper, lineWidth: Self.width / leafScale)
                    .overlay {
                        RoundedRectangle(cornerRadius: 6.5 / leafScale, style: .continuous)
                            .inset(by: 1.5 / leafScale)
                            .strokeBorder(DSColor.readerInk, lineWidth: 3 / leafScale)
                    }
                    .frame(width: frame.width, height: frame.height)
                    .offset(x: frame.minX, y: frame.minY)
                    .transition(.opacity)
            }
        }
        .animation(reduceMotion ? nil : .easeInOut(duration: 0.3), value: mark)
        .animation(reduceMotion ? nil : .easeInOut(duration: 0.3), value: leafScale)
        .background {
            // VoiceOver's three-finger swipe turns the page only while the page is whole, so with VoiceOver it comes
            // closer only when that is asked for.
            PanelFollower(pageID: pageID, wish: wish, covered: covered,
                          canZoom: canZoom && (!voiceOver || askedFor != nil), leafScale: $leafScale)
        }
        // The place is measured from the artwork's left edge in every language.
        .environment(\.layoutDirection, .leftToRight)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    private var wish: PanelFollowing.Wish {
        if let askedFor { return .asked(askedFor) }
        guard PanelFollowing.leads(followsPanels: followsPanels, reducesMotion: reduceMotion, showsWholePage: canZoom) else {
            return .nothing
        }
        return places.wish(of: narrator.queue, on: pageID)
    }

    private var mark: SheetPlaces.Mark? { places.mark(of: narrator.queue, on: pageID) }

    /// The width of the ring.
    private static let width: CGFloat = 6

    /// The ring lies inside a panel's edge, and around a balloon, whose words fill it. At the edge of the page it stays
    /// whole.
    private func frame(on size: CGSize) -> CGRect? {
        switch mark {
        case .panel(let place): return frame(of: place, on: size)
        case .balloon(let place):
            let room = Self.width / leafScale
            return frame(of: place, on: size).insetBy(dx: -room, dy: -room).intersection(CGRect(origin: .zero, size: size))
        case nil: return nil
        }
    }

    private func frame(of place: NarrationPlace, on size: CGSize) -> CGRect {
        CGRect(x: size.width * place.x, y: size.height * place.y, width: size.width * place.width, height: size.height * place.height)
    }
}

/// Tells the leaf around the artwork what is being read. It lies behind the ring, as large as the artwork.
private struct PanelFollower: UIViewRepresentable {
    let pageID: String
    let wish: PanelFollowing.Wish
    let covered: EdgeInsets
    let canZoom: Bool
    @Binding var leafScale: CGFloat

    func makeUIView(context: Context) -> PanelFollowerView {
        PanelFollowerView()
    }

    func updateUIView(_ view: PanelFollowerView, context: Context) {
        let leafScale = $leafScale
        view.onLeafScale = { leafScale.wrappedValue = $0 }
        view.follow(wish, on: pageID, covered: covered, canZoom: canZoom)
    }
}

final class PanelFollowerView: UIView {
    private(set) var pageID = ""
    private(set) var wish = PanelFollowing.Wish.nothing
    private(set) var covered = EdgeInsets()
    private(set) var canZoom = false
    var onLeafScale: ((CGFloat) -> Void)?
    var leafScale: CGFloat = 1 {
        didSet {
            guard leafScale != oldValue else { return }
            // A turn can put the leaf away while SwiftUI is updating it, when its state may not change.
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                self.onLeafScale?(self.leafScale)
            }
        }
    }

    func follow(_ wish: PanelFollowing.Wish, on pageID: String, covered: EdgeInsets, canZoom: Bool) {
        guard wish != self.wish || pageID != self.pageID || covered != self.covered || canZoom != self.canZoom else {
            return
        }
        self.wish = wish
        self.pageID = pageID
        self.covered = covered
        self.canZoom = canZoom
        report()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        report()
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        report()
    }

    /// The picture is going and its page stays, which is shown whole meanwhile.
    override func willMove(toWindow newWindow: UIWindow?) {
        super.willMove(toWindow: newWindow)
        if newWindow == nil { guide?.moveSoon() }
    }

    private func report() {
        guard window != nil, bounds.height > 0 else { return }
        guide?.hear(self)
    }

    private var guide: ReaderLeafGuide? {
        var view = superview
        while let current = view, !(current is ReaderLeafScrollView) { view = current.superview }
        return (view as? ReaderLeafScrollView)?.guide
    }
}

extension View {
    /// The overlay that marks what Read to me is reading on `page`, and brings a panel asked for by name closer.
    func narrationHighlight(page: PublishedBookPage, places: SheetPlaces, covered: EdgeInsets, canZoom: Bool,
                            askedFor: NarrationPlace?) -> some View {
        modifier(NarrationHighlight(page: page, places: places, covered: covered, canZoom: canZoom, askedFor: askedFor))
    }
}
