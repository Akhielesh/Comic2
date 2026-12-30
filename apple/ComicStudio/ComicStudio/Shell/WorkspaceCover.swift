import Accessibility
import SwiftUI
import UIKit

/// R73, R75, EXPERIENCE § 2.4 and § 4.6.21: the studio workspace, a full-screen task over the tabs. It shows the app's one
/// Studio session, as it was left or at the place asked for (`.path`), and closes with its floating Close, the Studio's
/// own way out, or Back at the Studio's start.
struct WorkspaceLayer: Presentable {
    /// The tab it was opened from, for Close's VoiceOver hint.
    var origin: AppSection = .myComics
    /// What to open: `.studio`, `.myComics` or a `.path`.
    var destination: WebStudioDestination = .studio
    /// The shell brings the workspace back after a launch, at the place it was at.
    var isRestored = false
    /// The shell goes to another tab as the workspace opens: closing it does not come back to the screen that was there.
    var changesTab = false

    var style: PresentationStyle { .cover }
    /// R75: ⌘W and Escape belong to the studio's own dialogs and pages. Whether the studio has nothing left to go back
    /// to changes while the workspace is up, so the shell asks `StudioSession.closesOnCommand` instead.
    var closesOnCommand: Bool { false }
    var route: PresentationRoute? { .workspace }

    func makeContent() -> some View {
        WorkspaceCover(origin: origin, destination: destination, isRestored: isRestored, changesTab: changesTab)
    }
}

/// The workspace's native frame. A placeholder (`StudioWaitView`) sits under the web view, so it shows until the studio's
/// page is there; VoiceOver hears "Opening" and the same name once instead. A wait that has something to tap comes above
/// the web view, as Close does, and goes back under it with the page. Close floats at the top leading corner inside
/// the safe area, where the reader's own first button stands, in the system glass style, first in VoiceOver order; it
/// steps aside only where the studio shows a header with its own way out. A swipe from the left edge at the Studio's start
/// takes the whole page along (`SwipedWorkspace`).
struct WorkspaceCover: View {
    let origin: AppSection
    var destination: WebStudioDestination = .studio
    var isRestored = false
    var changesTab = false
    @Environment(\.dismiss) private var dismiss
    @Environment(PresentationStack.self) private var presentations
    /// Where the studio is while the workspace is open: when the system ends the app, the next launch opens the
    /// workspace there again (R27). Holds a comic's id at most.
    @SceneStorage("workspace.path") private var savedPath = ""
    @ObservedObject private var web = StudioSession.shared.web
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var showsProgress = false
    @State private var stage = StudioWait.Stage.opening
    /// The last place VoiceOver has been told of, or was already at.
    @State private var announced: String?
    @State private var swipe = WorkspaceSwipe()

    /// A place on its way to the screen, or there.
    private struct Opening: Equatable {
        let place: StudioPath?
        /// Try again, and coming back to a page that is not there yet, are a new wait for the same place.
        let ask: Int
        /// On its way, with nothing of the page or of a failure over the placeholder.
        let isWaiting: Bool
    }

    var body: some View {
        SwipedWorkspace(swipe: swipe, showsScreenUnder: !changesTab) { page }
            .environment(swipe)
            .onAppear { swipe.onLeave = leaveAtOnce }
            .onDisappear { swipe.onLeave = nil }
    }

    private var page: some View {
        ZStack {
            StudioWaitView(wait: wait, comic: comic, showsProgress: showsProgress, stage: stage,
                           onTryAgain: offersTryAgain ? tryAgain : nil)
                .allowsHitTesting(offersTryAgain && !swipe.isMoving)
                .zIndex(offersTryAgain ? 1 : 0)
            // The Studio's own header has its way out in the corner where a window's controls are.
            WebStudioView(destination: opening, onOpenPublication: openReader, onLeave: leave)
                .dsClearOfWindowControls(.top, sizeToFit: true)
        }
        .overlay(alignment: .topLeading) {
            // A page that is put aside takes its header, and the way out in it, along.
            if session.showsClose || web.isPutAside { closeButton.allowsHitTesting(!swipe.isMoving) }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("workspace")
        .modalForVoiceOverOnIOS17()
        .accessibilityAction(.escape) { session.escape() }
        .background(DSColor.paper.ignoresSafeArea())
        // There is one Studio, and it is in this window now: a sign-in it asks for shows here.
        .onAppear {
            AccountSession.shared.studioWindow = presentations
            MyComicsStore.shared.studioOpened()
        }
        .onChange(of: session.place, initial: true) { old, new in
            if let saved = StudioRestore.saved(from: old, to: new) { savedPath = saved }
        }
        .onChange(of: web.painted) { _, isPainted in
            // The words are in the studio now, which keeps them from here on.
            if isPainted, let path = web.opening { NewComicDrafts.shared.studioOpened(with: path) }
        }
        .task(id: Opening(place: session.place, ask: web.asks, isWaiting: isWaiting)) { await waitForPage() }
    }

    private var session: StudioSession { .shared }

    private var isWaiting: Bool { !web.painted && web.failure == nil }

    private var offersTryAgain: Bool { isWaiting && stage.offersTryAgain }

    private func tryAgain() {
        // The button goes as it is tapped: what happens now is said again.
        announced = nil
        web.retry()
    }

    /// What says that the studio is on its way: a sign of it after 2 s, and other words the longer it takes, each spoken
    /// once.
    private func waitForPage() async {
        let wait = wait
        let isNew = wait.announcement != announced
        announced = wait.announcement
        guard isWaiting else {
            // The words stay as they are while the page fades in over them.
            guard await pause(0.3) else { return }
            showsProgress = false
            show(.opening)
            return
        }
        showsProgress = false
        show(.opening)
        // A page that comes back by itself at the same place is not announced again.
        if isNew { UIAccessibility.post(notification: .announcement, argument: wait.announcement) }
        guard await pause(StudioWait.showsProgressAfter) else { return }
        showsProgress = true
        var waited = StudioWait.showsProgressAfter
        for next in [StudioWait.Stage.long, .slow] {
            guard await pause(next.startsAfter - waited) else { return }
            waited = next.startsAfter
            show(next)
            var spoken = AttributedString(wait.line(at: next))
            spoken.accessibilitySpeechAnnouncementPriority = .low
            AccessibilityNotification.Announcement(spoken).post()
        }
    }

    /// What stands there moves only to make room for the button, or to take it back.
    private func show(_ next: StudioWait.Stage) {
        let moves = next.offersTryAgain != stage.offersTryAgain && !reduceMotion
        withAnimation(moves ? .easeOut(duration: 0.2) : nil) { stage = next }
    }

    /// False when the wait is over before its time.
    private func pause(_ seconds: TimeInterval) async -> Bool {
        #if DEBUG && targetEnvironment(simulator)
        let seconds = StudioTestPage.wait(seconds)
        #endif
        return (try? await Task.sleep(for: .seconds(seconds))) != nil
    }

    private var place: StudioPath? { session.place ?? opening.studioPath }

    /// The comic that is opening, when My comics has it.
    private var comic: MyComic? { place?.myComic }

    private var wait: StudioWait {
        if let comic { return StudioWait(comic) }
        let isNewComic = place?.comicID == nil && (web.opening ?? destination.studioPath)?.startsComic == true
        return isNewComic ? .newComic : .studio
    }

    /// The place asked for, or the one the workspace was at when the system ended the app.
    private var opening: WebStudioDestination {
        #if DEBUG && targetEnvironment(simulator)
        if DebugLaunchRoute.isUITestLaunch { return destination }
        #endif
        guard case .studio = destination,
              let place = StudioRestore.path(saved: savedPath, isRestored: isRestored,
                                             remembersPlace: session.remembersPlace) else { return destination }
        return .path(place.string)
    }

    private func leave() {
        savedPath = ""
        dismiss()
    }

    /// After a swipe that has taken the page off the screen: nothing is left to slide away.
    private func leaveAtOnce() {
        savedPath = ""
        var transaction = Transaction()
        transaction.disablesAnimations = true
        withTransaction(transaction) {
            if let level = presentations.workspaceLevel { presentations.dismiss(from: level) } else { dismiss() }
        }
    }

    /// A published comic opens in the app's own reader over the workspace. A shared link has no native page.
    private func openReader(_ url: URL) -> Bool {
        guard let link = PublishedComicLink(url.absoluteString) else { return false }
        return presentations.present(ReaderLayer(url: link.url))
    }

    private var closeButton: some View {
        Button {
            leave()
        } label: {
            Image(systemName: "xmark")
                .font(.body.weight(.semibold))
                .frame(width: 28, height: 28)
        }
        .dsGlassButtonStyle()
        .buttonBorderShape(.circle)
        .tint(DSColor.ink)
        // The circle does not grow, so the cross in it stops where a bar's buttons do; a long press shows it large.
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
        .accessibilityLabel(Self.closeTitle)
        .accessibilityHint(origin.returnHint)
        .accessibilityInputLabels([Self.closeTitle, "Close"])
        .accessibilityShowsLargeContentViewer { Label(Self.closeTitle, systemImage: "xmark") }
        .accessibilityIdentifier("workspace.close")
        .accessibilitySortPriority(1)
        // The system draws the circle as large as it likes: a touch just beside it counts too.
        .background {
            Color.clear
                .frame(minWidth: 48, minHeight: 48)
                .contentShape(Rectangle())
                .onTapGesture { leave() }
                .accessibilityHidden(true)
        }
        .padding(.leading, 20)
        .padding(.top, 1)
        .dsClearOfWindowControls()
    }

    private static let closeTitle = "Close Studio"
}

/// What stands in the studio's place until its page is there: the comic itself, or what is about to open, on an empty
/// page. Only seen, and VoiceOver is told by the workspace, until there is something to tap.
private struct StudioWaitView: View {
    let wait: StudioWait
    let comic: MyComic?
    let showsProgress: Bool
    let stage: StudioWait.Stage
    /// Nil while there is nothing to do but wait.
    let onTryAgain: (() -> Void)?

    var body: some View {
        // In a low window, or at the largest text sizes, the picture gives way before the words do.
        ViewThatFits(in: .vertical) {
            content(pictureWidth: 160)
            content(pictureWidth: 96)
            content(pictureWidth: nil)
            // Clear of Close, which stands over its top corner.
            ScrollView { content(pictureWidth: nil).frame(maxWidth: .infinity) }
                .padding(.top, 32)
        }
        .multilineTextAlignment(.center)
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityHidden(onTryAgain == nil)
    }

    private func content(pictureWidth: CGFloat?) -> some View {
        VStack(spacing: 0) {
            if let pictureWidth {
                Group {
                    if let comic {
                        MyComicCover(comic: comic, width: pictureWidth)
                    } else {
                        EmptyComicPage(width: pictureWidth)
                    }
                }
                .padding(.bottom, 20)
            }
            Text(wait.title)
                .font(.system(.title2, design: .serif, weight: .bold))
                .foregroundStyle(DSColor.ink)
                .lineLimit(3)
                .minimumScaleFactor(0.6)
            if let standing = wait.standing {
                Text(standing)
                    .font(.subheadline)
                    .padding(.top, 6)
            }
            Text(wait.line(at: stage))
                .font(.footnote)
                .padding(.top, 6)
            // Its room is kept, so nothing moves when it comes.
            ProgressView()
                .tint(DSColor.ink)
                .opacity(showsProgress ? 1 : 0)
                .accessibilityHidden(true)
                .padding(.top, 14)
            if stage.offersTryAgain {
                Button("Try again") { onTryAgain?() }
                    .buttonStyle(OutlineButtonStyle())
                    .accessibilityIdentifier("workspace.tryAgain")
                    .padding(.top, 20)
            }
        }
        .foregroundStyle(DSColor.muted)
    }
}

/// A comic page with its panels drawn and nothing in them yet.
private struct EmptyComicPage: View {
    let width: CGFloat

    var body: some View {
        let height = width * 1.5
        let margin = width * 0.1
        let gap = width * 0.06
        let inner = width - 2 * margin
        let rows = (height - 2 * margin - 2 * gap) / 10
        VStack(spacing: gap) {
            panel.frame(height: rows * 4)
            HStack(spacing: gap) {
                panel.frame(width: (inner - gap) * 0.42)
                panel
            }
            .frame(height: rows * 3)
            panel.frame(height: rows * 3)
        }
        .padding(margin)
        .frame(width: width, height: height)
        .background(DSColor.paper, in: RoundedRectangle(cornerRadius: 6))
        .overlay { RoundedRectangle(cornerRadius: 6).strokeBorder(DSColor.ink.opacity(0.12), lineWidth: 1) }
    }

    private var panel: some View {
        Rectangle().strokeBorder(DSColor.ink, lineWidth: 2)
    }
}

extension StudioPath {
    /// The person's own comic there, when My comics has it.
    @MainActor
    var myComic: MyComic? {
        guard let id = comicID else { return nil }
        return MyComicsStore.shared.comics?.first { $0.id == id }
    }
}

private extension View {
    /// The workspace covers the tabs, and VoiceOver must stay on it. On iOS 17 the tabs under a SwiftUI full-screen
    /// cover stay reachable (the shell smoke test found My comics hittable under the workspace on iOS 17.5), so there
    /// the workspace carries the modal trait. From iOS 18 the cover already keeps them out (the same test passes on
    /// iOS 18.5 and 27.2 without the trait), and the trait would cost more than it gives: UI tests see a modal container
    /// as an alert, and accessibility hit-testing stays inside it, so the page under a sheet presented over the
    /// workspace (the Safari sheet, which UIKit puts outside this container) still reads as reachable.
    @ViewBuilder
    func modalForVoiceOverOnIOS17() -> some View {
        if #available(iOS 18.0, macCatalyst 18.0, *) {
            self
        } else {
            accessibilityAddTraits(.isModal)
        }
    }
}
