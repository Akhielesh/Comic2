import SwiftUI

/// The workspace on its way out under a finger (EXPERIENCE.md § 2.4). `StudioWebContainer` follows the finger and tells
/// it here; `SwipedWorkspace` draws it.
@MainActor
@Observable
final class WorkspaceSwipe {
    /// Where the page's left edge is.
    private(set) var x: CGFloat = 0
    /// The page's width when the finger came down.
    private(set) var width: CGFloat = 0
    /// From the finger's first move until the page is at rest again, or gone.
    private(set) var isMoving = false

    /// Closes the workspace once its page has left the screen, with no movement of its own.
    @ObservationIgnored var onLeave: (() -> Void)?
    @ObservationIgnored private var isLeaving = false
    /// Counts the swipes, so the end of one that was taken up again is not the end of the next.
    @ObservationIgnored private var swipe = 0

    /// A finger takes hold of the page. False when the page is leaving already.
    func begin(width: CGFloat) -> Bool {
        guard !isLeaving, width > 0 else { return false }
        swipe += 1
        self.width = width
        isMoving = true
        return true
    }

    func move(finger: CGFloat) {
        x = StudioSwipe.offset(finger: finger, width: width)
    }

    /// The finger lifted: the page goes on out, or comes back.
    func end(velocity: CGFloat) {
        guard StudioSwipe.leaves(page: x, width: width, velocity: velocity) else {
            comeBack()
            return
        }
        isLeaving = true
        let time = StudioSwipe.leaveTime(page: x, width: width, velocity: velocity)
        withAnimation(.easeOut(duration: time)) { x = width } completion: { [weak self] in self?.leave() }
    }

    func comeBack() {
        let swipe = swipe
        withAnimation(.spring(duration: 0.3, bounce: 0)) { x = 0 } completion: { [weak self] in
            guard let self, self.swipe == swipe else { return }
            isMoving = false
        }
    }

    private func leave() {
        onLeave?()
        Task {
            // A workspace that is still there after that must not stay a picture nobody can touch.
            try? await Task.sleep(for: .seconds(1))
            isLeaving = false
            comeBack()
        }
    }
}

/// The workspace's page where the finger has it, over the screen it was opened from. A view of its own, so a move draws
/// nothing of the page again.
struct SwipedWorkspace<Page: View>: View {
    let swipe: WorkspaceSwipe
    /// False when the window still shows another tab as the workspace opens: its picture would be of the wrong one.
    let showsScreenUnder: Bool
    let page: Page

    init(swipe: WorkspaceSwipe, showsScreenUnder: Bool, @ViewBuilder page: () -> Page) {
        self.swipe = swipe
        self.showsScreenUnder = showsScreenUnder
        self.page = page()
    }

    var body: some View {
        page
            .background { shadow }
            .modifier(Shift(x: swipe.x).ignoredByLayout())
            .background { if showsScreenUnder { underlay } }
            // The cover stays opaque, so nothing of the tabs is reached or read through it.
            .background(DSColor.paper.ignoresSafeArea())
    }

    private var underlay: some View {
        WorkspaceUnderlay(isShown: swipe.isMoving, person: AccountSession.shared.user?.id)
            .ignoresSafeArea()
            .modifier(Shift(x: StudioSwipe.underlayOffset(page: swipe.x, width: swipe.width)).ignoredByLayout())
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }

    /// Along the page's left edge, outside it.
    private var shadow: some View {
        Color.clear
            .overlay(alignment: .leading) {
                LinearGradient(colors: [DSColor.readerNight.opacity(0), DSColor.readerNight.opacity(0.18)],
                               startPoint: .leading, endPoint: .trailing)
                    .frame(width: 12)
                    .offset(x: -12)
            }
            .ignoresSafeArea()
            .opacity(StudioSwipe.shade(page: swipe.x, width: swipe.width))
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

/// Draws a view to the side of where it is. Its layout stays: a page that moved in the layout would leave the safe area
/// behind, and the Studio would lay itself out again under the finger.
private struct Shift: GeometryEffect {
    var x: CGFloat

    var animatableData: CGFloat {
        get { x }
        set { x = newValue }
    }

    func effectValue(size: CGSize) -> ProjectionTransform {
        ProjectionTransform(CGAffineTransform(translationX: x, y: 0))
    }
}
