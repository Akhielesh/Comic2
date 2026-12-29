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

    var style: PresentationStyle { .cover }
    /// R75: ⌘W and Escape belong to the studio's own dialogs and pages. Whether the studio has nothing left to go back
    /// to changes while the workspace is up, so the shell asks `StudioSession.closesOnCommand` instead.
    var closesOnCommand: Bool { false }
    var route: PresentationRoute? { .workspace }

    func makeContent() -> some View {
        WorkspaceCover(origin: origin, destination: destination, isRestored: isRestored)
    }
}

/// The workspace's native frame. A placeholder (the comic's cover and title, or the studio's name, "Opening…", and a
/// progress indicator only after 2 s) sits under the web view, so it shows wherever the studio has not painted yet;
/// VoiceOver hears "Opening" and the same name once instead. Close floats at the top leading corner inside the safe
/// area, in the system glass style, first in VoiceOver order; it steps aside only where the studio shows a header with
/// its own way out.
struct WorkspaceCover: View {
    let origin: AppSection
    var destination: WebStudioDestination = .studio
    var isRestored = false
    @Environment(\.dismiss) private var dismiss
    @Environment(PresentationStack.self) private var presentations
    /// Where the studio is while the workspace is open: when the system ends the app, the next launch opens the
    /// workspace there again (R27). Holds a comic's id at most.
    @SceneStorage("workspace.path") private var savedPath = ""
    @ObservedObject private var web = StudioSession.shared.web
    @State private var showsProgress = false
    /// The last place VoiceOver has been told of, or was already at.
    @State private var announced: String?

    /// A place on its way to the screen, or there.
    private struct Opening: Equatable {
        let place: StudioPath?
        let isPainted: Bool
    }

    var body: some View {
        ZStack {
            placeholder
            // The Studio's own header has its way out in the corner where a window's controls are.
            WebStudioView(destination: opening, onOpenPublication: openReader, onLeave: leave)
                .dsClearOfWindowControls(.top, sizeToFit: true)
        }
        .overlay(alignment: .topLeading) {
            // A page that is put aside takes its header, and the way out in it, along.
            if session.showsClose || web.isPutAside { closeButton }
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
        .task(id: Opening(place: session.place, isPainted: web.painted)) {
            showsProgress = false
            let words = comic.map { "Opening " + $0.title } ?? "Opening the studio"
            let isNew = words != announced
            announced = words
            guard !web.painted else { return }
            // A page that comes back by itself at the same place is not announced again.
            if isNew { UIAccessibility.post(notification: .announcement, argument: words) }
            try? await Task.sleep(for: .seconds(2))
            if !Task.isCancelled { showsProgress = true }
        }
    }

    private var session: StudioSession { .shared }

    /// The comic that is opening, when My comics has it.
    private var comic: MyComic? {
        guard let id = (session.place ?? opening.studioPath)?.comicID else { return nil }
        return MyComicsStore.shared.comics?.first { $0.id == id }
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

    /// A published comic opens in the app's own reader over the workspace. A shared link has no native page.
    private func openReader(_ url: URL) -> Bool {
        guard let link = PublishedComicLink(url.absoluteString) else { return false }
        return presentations.present(ReaderLayer(url: link.url))
    }

    private var placeholder: some View {
        VStack(spacing: 10) {
            if let comic {
                MyComicCover(comic: comic, width: 112)
                    .padding(.bottom, 6)
            } else {
                Image(systemName: "square.stack")
                    .font(.largeTitle)
                    .foregroundStyle(DSColor.muted)
            }
            Text(comic?.title ?? "Studio")
                .font(.title2.weight(.semibold))
                .foregroundStyle(DSColor.ink)
                .lineLimit(3)
                .minimumScaleFactor(0.6)
            Text("Opening…")
                .font(.body)
                .foregroundStyle(DSColor.muted)
            if showsProgress {
                ProgressView()
                    .tint(DSColor.ink)
                    .padding(.top, 6)
            }
        }
        .multilineTextAlignment(.center)
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityHidden(true)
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
        .accessibilityLabel("Close Studio")
        .accessibilityHint(origin.returnHint)
        .accessibilityInputLabels(["Close Studio", "Close"])
        .accessibilityIdentifier("workspace.close")
        .accessibilitySortPriority(1)
        .padding(.leading, 12)
        .padding(.top, 4)
        .dsClearOfWindowControls()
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
