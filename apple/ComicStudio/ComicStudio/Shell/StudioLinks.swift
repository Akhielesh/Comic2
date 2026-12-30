import SwiftUI

// Links to a comic in the studio and to My comics (EXPERIENCE § 2.7). The shell answers them (`AppShell`), whether they
// come from the form or from outside; what is here is what it needs for one to a comic that My comics does not have.

private struct OpenStudioLinkKey: EnvironmentKey {
    static var defaultValue: (@MainActor (IncomingLink) -> Void)? { nil }
}

extension EnvironmentValues {
    /// Goes where a link to the studio or to My comics leads, set by the shell. Unlike `openStudioPath`, which the app's
    /// own rows use for the person's own comics, it signs in first and finds out whose comic it is.
    var openStudioLink: (@MainActor (IncomingLink) -> Void)? {
        get { self[OpenStudioLinkKey.self] }
        set { self[OpenStudioLinkKey.self] = newValue }
    }
}

/// Asks once, for the person's own tap on a link, whether they have this comic. One link is asked about at a time.
@MainActor
@Observable
final class StudioLinkCheck {
    private(set) var isUnderWay = false
    @ObservationIgnored private var task: Task<Void, Never>?

    /// Longer nobody waits with a button that seems to do nothing: the studio opens and says what is wrong.
    private static let patience = 5.0

    func ask(about comic: UUID, of person: String, then go: @escaping @MainActor (OwnComicOutcome) -> Void) {
        stop()
        isUnderWay = true
        task = Task {
            let read = Task { () -> OwnComicOutcome in
                do {
                    _ = try await AccountSession.shared.api.ownComic(comic, of: person, policy: .once)
                    return .readable
                } catch {
                    return OwnComicOutcome(error)
                }
            }
            let outcome = await FirstAnswer<OwnComicOutcome?>.value(of: read, within: Self.patience) ?? .failed
            read.cancel()
            // A newer link, or the form closed meanwhile.
            guard !Task.isCancelled else { return }
            task = nil
            isUnderWay = false
            // Somebody else's session has nothing to do with it.
            guard AccountSession.shared.user?.id == person else { return }
            go(outcome)
        }
    }

    /// Goes on with a link once the sheet that was closed a moment ago has left the screen: SwiftUI drops what is shown
    /// before that. A newer link stops this too.
    func afterSheet(_ go: @escaping @MainActor () -> Void) {
        stop()
        isUnderWay = true
        task = Task {
            try? await Task.sleep(for: .seconds(QuestionRoom.leaving))
            guard !Task.isCancelled else { return }
            task = nil
            isUnderWay = false
            go()
        }
    }

    /// The answer opens nothing any more.
    func stop() {
        task?.cancel()
        task = nil
        if isUnderWay { isUnderWay = false }
    }
}

/// “This comic isn’t in your account.”, over what was there when the link was opened.
struct ComicNotInAccountLayer: Presentable {
    let goToLibrary: @MainActor () -> Void

    var style: PresentationStyle { .formSheet }

    func makeContent() -> some View {
        ComicNotInAccountPage(goToLibrary: goToLibrary)
    }
}

private struct ComicNotInAccountPage: View {
    let goToLibrary: @MainActor () -> Void
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let palette = ReaderPalette(colorScheme: colorScheme)
        NavigationStack {
            ComicNotInAccountState(palette: palette, goToLibrary: goToLibrary)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(palette.paper, ignoresSafeAreaEdges: .all)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) { CloseLinkButton() } }
        }
    }
}

/// Open shared link on iPad and Mac: the reader's form as a sheet of its own. On iPhone it fills the reader's screen,
/// which the comic then takes over.
struct LinkFormLayer: Presentable {
    /// Opens a published comic.
    let open: @MainActor (URL) -> Void

    var style: PresentationStyle { .formSheet }

    func makeContent() -> some View {
        LinkFormPage(open: open)
    }
}

private struct LinkFormPage: View {
    let open: @MainActor (URL) -> Void
    @State private var input = ""

    var body: some View {
        NavigationStack {
            ReaderLinkForm(input: $input) {
                if let link = PublishedComicLink(input) { open(link.url) }
            }
            .navigationTitle("Open shared link")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { CloseLinkButton() } }
        }
        .tint(DSColor.ink)
    }
}

/// The cross in the corner, as the reader has it.
private struct CloseLinkButton: View {
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        Button { dismiss() } label: {
            // The name shows large when the button is held at the accessibility text sizes.
            Label("Close", systemImage: "xmark")
                .labelStyle(.iconOnly)
                .font(.body.weight(.semibold))
        }
        .tint(DSColor.ink)
        .accessibilityLabel("Close")
        .accessibilityHint("Back to where you were.")
        .accessibilityInputLabels(["Close", "Done"])
        .accessibilityIdentifier("sharedLink.close")
    }
}
