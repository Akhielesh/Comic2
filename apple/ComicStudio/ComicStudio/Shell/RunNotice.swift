import SwiftUI
import UIKit

/// EXPERIENCE § 2.5: the end of the work on a comic, told over the reader. Its words are those of the line over the tabs,
/// with the comic's title, Open and a close button. Open leads to the studio at that comic and comes back to the page;
/// nothing here starts or spends.
struct RunNotice: View {
    let line: RunLine
    let comic: MyComic?
    /// At most this much of the screen: more words than fit scroll.
    let height: CGFloat
    let onOpen: () -> Void
    let onClose: () -> Void
    @Environment(\.dynamicTypeSize) private var textSize
    @Environment(\.verticalSizeClass) private var verticalSize

    var body: some View {
        card
            .background(DSColor.paper, in: shape)
            .overlay { shape.strokeBorder(DSColor.controlEdge, lineWidth: 1) }
            .foregroundStyle(DSColor.ink)
            // Its own container, before the reader's bar and page, so it is found right after it was announced.
            .accessibilityElement(children: .contain)
            .accessibilitySortPriority(1)
            .accessibilityAction(.escape, onClose)
            .frame(maxWidth: 480, maxHeight: height, alignment: .top)
    }

    private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: 12, style: .continuous) }

    /// The buttons go under words of the largest sizes. An iPhone on its side has no height for that, but the width.
    private var card: some View {
        let isLarge = textSize.isAccessibilitySize
        let layout = isLarge && verticalSize != .compact
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8)) : AnyLayout(HStackLayout(spacing: 12))
        return layout {
            if !isLarge {
                MyComicCover(comic: comic ?? .unread(line.comicID), width: 32)
                    // The symbol of a comic without a cover stays inside it.
                    .dynamicTypeSize(.large)
            }
            ViewThatFits(in: .vertical) {
                words
                ScrollView { words }
            }
            HStack(spacing: 0) {
                Button("Open", action: onOpen)
                    .buttonStyle(OutlineButtonStyle(fillsWidth: isLarge && verticalSize != .compact))
                    .accessibilityHint("Opens this comic in the studio.")
                    .accessibilityIdentifier("run.notice.open")
                close
            }
        }
        .padding(.leading, 12)
        .padding(.trailing, 4)
        .padding(.vertical, 10)
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(line.words)
                .font(.subheadline.weight(.semibold))
            if let comic {
                Text(comic.title)
                    .font(.system(.subheadline, design: .serif, weight: .bold))
                    .foregroundStyle(DSColor.muted)
                    .lineLimit(textSize.isAccessibilitySize ? nil : 2)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityAddTraits(.isStaticText)
        .accessibilityLabel(line.spoken)
        .accessibilityIdentifier("run.notice")
    }

    private var close: some View {
        Button(action: onClose) {
            Image(systemName: "xmark")
                .font(.subheadline.weight(.semibold))
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Close notice")
        .accessibilityIdentifier("run.notice.close")
    }
}

extension View {
    /// The end of the work on a comic shows over this reader, and not again over the tabs. For a layer of the
    /// presentation stack.
    func tellsOfRuns() -> some View { modifier(RunNoticeHost()) }
}

/// `RunNoticeTiming` over one reader. Only while there is an end to tell does it look at the screen, a few times a second:
/// nothing says when a sheet, a question or a finger has gone.
private struct RunNoticeHost: ViewModifier {
    @State private var follower = StudioRunFollower.shared
    @State private var shown: RunLine?
    @State private var course = Course()
    @Environment(\.openStudioPath) private var openStudioPath
    @Environment(\.presentedLayer) private var layer
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(PresentationStack.self) private var presentations

    /// What has happened so far. Not observed: it changes at every look.
    @MainActor
    private final class Course {
        var timing = RunNoticeTiming(stay: RunNoticeHost.stay)
        weak var place: UIView?
    }

    /// The room of the reader's bar, which stays free also while the bar is hidden.
    private static let bar: CGFloat = 52
    private static let look: Duration = .milliseconds(250)

    private static var stay: TimeInterval {
        #if DEBUG && targetEnvironment(simulator)
        // One look at the screen can take a busy CI simulator longer than the notice stays.
        if let stay = ProcessInfo.processInfo.environment["COMIC_UI_TEST_NOTICE_STAY"].flatMap(TimeInterval.init) { return stay }
        #endif
        return RunLine.settledStay
    }

    private struct Watch: Equatable {
        let line: RunLine?
        let isActive: Bool
    }

    func body(content: Content) -> some View {
        let news = follower.newsForReader
        content
            .background { RunNoticePlace { course.place = $0 }.accessibilityHidden(true) }
            .overlay {
                if let line = shown {
                    let comic = follower.comic(line.comicID)
                    GeometryReader { room in
                        RunNotice(line: line.current(for: comic), comic: comic, height: room.size.height / 3,
                                  onOpen: { open(line) }, onClose: { close(line) })
                            .padding(.horizontal, 12)
                            .padding(.top, Self.bar)
                            .frame(maxWidth: .infinity)
                    }
                    .transition(arrival)
                }
            }
            .task(id: Watch(line: news, isActive: scenePhase == .active)) {
                if scenePhase == .active { await tell() }
            }
    }

    private var arrival: AnyTransition { reduceMotion ? .opacity : .offset(y: -40).combined(with: .opacity) }

    private func tell() async {
        let clock = ContinuousClock()
        var last = clock.now
        while !Task.isCancelled {
            let now = clock.now
            let news = follower.newsForReader
            let events = course.timing.pass(last.duration(to: now) / .seconds(1), line: news, at: moment)
            last = now
            if shown != course.timing.shown {
                withAnimation(.easeOut(duration: 0.25)) { shown = course.timing.shown }
            }
            for event in events {
                switch event {
                case .announce(let line): follower.announce(line)
                case .seen(let line): follower.wasSeen(line)
                }
            }
            guard news != nil else { return }
            try? await Task.sleep(for: Self.look)
        }
    }

    private var moment: RunNoticeTiming.Moment {
        guard let place = course.place, WindowInFront.shared.isInFront(place.window),
              presentations.layers.isInFront(layer), presentations.layers.outsideModals.isEmpty,
              WebUIPanels.isUncovered(place) else { return RunNoticeTiming.Moment(isInSight: false) }
        let page = PageUnderHand(around: place)
        return RunNoticeTiming.Moment(
            isInSight: true, isZoomed: page.isZoomed, isMoving: page.isMoving,
            isReadAloud: PublishedNarrator.current?.isPlaying == true,
            staysUntilClosed: UIAccessibility.isVoiceOverRunning || UIAccessibility.isSwitchControlRunning
        )
    }

    private func close(_ line: RunLine) {
        withAnimation(.easeOut(duration: 0.25)) { shown = nil }
        follower.closedOverReader(line)
    }

    /// The Studio opens over the reader. The notice goes at once: the news is where it leads.
    private func open(_ line: RunLine) {
        // A second tap, while it fades, would open one more.
        guard shown != nil else { return }
        let path = follower.path(for: line)
        close(line)
        openStudioPath?(path)
    }
}

/// Whether the person has the reader's page in hand, from the scroll views, drags and fields on the screen `place` is on.
@MainActor
private struct PageUnderHand {
    private(set) var isZoomed = false
    private(set) var isMoving = false

    init(around place: UIView) {
        var screen = place
        while let above = screen.superview, !(above is UIWindow) { screen = above }
        look(at: screen)
    }

    private mutating func look(at view: UIView) {
        guard !view.isHidden, !(isZoomed && isMoving) else { return }
        if let scroll = view as? UIScrollView {
            if scroll.isTracking || scroll.isDragging || scroll.isDecelerating || scroll.isZooming { isMoving = true }
            // Read to me brings a page closer by itself.
            let isLed = (scroll as? ReaderLeafScrollView)?.guide.isLeading == true && PublishedNarrator.current != nil
            if scroll.zoomScale > 1.01, !isLed { isZoomed = true }
        }
        // The form for a link: the notice would lie on the words being typed.
        if (view as? UITextField)?.isEditing == true { isMoving = true }
        for gesture in view.gestureRecognizers ?? [] where gesture is UIPanGestureRecognizer || gesture is UIPinchGestureRecognizer {
            if gesture.state == .began || gesture.state == .changed { isMoving = true }
        }
        for part in view.subviews { look(at: part) }
    }
}

/// The reader's own place on the screen, for what only UIKit knows of it.
private struct RunNoticePlace: UIViewRepresentable {
    let found: @MainActor (UIView) -> Void

    func makeUIView(context: Context) -> UIView {
        let view = UIView()
        view.isUserInteractionEnabled = false
        found(view)
        return view
    }

    func updateUIView(_ view: UIView, context: Context) {}
}

/// Which of the app's windows the person uses. Side by side on an iPad both are active, and only the one they touched last
/// is in front.
@MainActor
final class WindowInFront: NSObject, UIGestureRecognizerDelegate {
    static let shared = WindowInFront()
    private weak var last: UIWindow?

    func follow(_ window: UIWindow?) {
        guard let window, window.gestureRecognizers?.contains(where: { $0.delegate === self }) != true else { return }
        last = window
        // It only hears of each touch and takes none.
        let listener = UITapGestureRecognizer()
        listener.cancelsTouchesInView = false
        listener.delegate = self
        window.addGestureRecognizer(listener)
    }

    func isInFront(_ window: UIWindow?) -> Bool {
        guard let window else { return false }
        guard let last, last !== window else { return true }
        return last.windowScene?.activationState != .foregroundActive
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        last = gestureRecognizer.view as? UIWindow
        return false
    }
}
