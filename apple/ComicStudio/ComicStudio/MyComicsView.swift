import SwiftUI

/// EXPERIENCE § 2.2, § 4.5 and § 4.6.19: My comics. Signed in, the person's comics, what needs them first; a tap opens one
/// in the studio. Signed out, one sentence and Sign in. Either way the comics already on this device follow (R70), and
/// the top bar carries the account and New comic, which opens the workspace on the studio's own start (R72).
struct MyComicsView: View {
    let onNewComic: () -> Void
    /// Not used any more: Sign in opens the native sheet. It goes with the shell's argument.
    var onSignIn: () -> Void = {}
    @State private var session = AccountSession.shared
    @State private var store = MyComicsStore.shared
    @State private var network = NetworkStatus.shared
    @State private var isOnScreen = false
    /// When the edit times were last worked out: with the list, not on a clock of its own.
    @State private var now = Date()
    @Environment(\.shellScrollToTopRequests) private var scrollToTopRequests
    @Environment(\.openStudioPath) private var openStudioPath
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var textSize
    @Environment(\.scenePhase) private var scenePhase
    @Environment(PresentationStack.self) private var presentations

    private static let top = "myComics.top"

    private var isSignedIn: Bool { session.phase == .signedIn }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 32) {
                    Group {
                        if isSignedIn { signedIn } else { signedOutPanel }
                    }
                    .id(Self.top)
                    OnThisDeviceSection()
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 16)
                .frame(maxWidth: isSignedIn ? 1100 : 720, alignment: .leading)
                .frame(maxWidth: .infinity)
            }
            .refreshable { await refresh(asked: true) }
            .onChange(of: scrollToTopRequests) { _, _ in
                withAnimation(reduceMotion ? nil : .default) {
                    proxy.scrollTo(Self.top, anchor: .top)
                }
            }
        }
        .background(DSColor.paper.ignoresSafeArea())
        .navigationTitle("My comics")
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                AccountAvatarButton()
                Button(action: onNewComic) {
                    Image(systemName: "plus")
                        .imageScale(.large)
                }
                .accessibilityLabel("New comic")
                .accessibilityHint("Starts a new comic in the studio.")
                .accessibilityInputLabels(["New comic", "Plus", "Add"])
                .accessibilityIdentifier("myComics.newComic")
            }
        }
        .navigationDestination(for: OnDeviceComicRoute.self) { route in
            ReaderView(comicID: route.id)
        }
        .onAppear {
            isOnScreen = true
            cameBack()
        }
        .onDisappear { isOnScreen = false }
        .onChange(of: scenePhase) { _, phase in if phase == .active { cameBack() } }
        .onChange(of: session.user?.id) { _, _ in cameBack() }
        .onChange(of: network.isOffline) { _, offline in if !offline { cameBack() } }
        // Back from the studio or a sheet: what changed there shows here.
        .onChange(of: presentations.showsLayers) { _, shows in if !shows { cameBack() } }
    }

    // MARK: Reading

    /// The screen is in front of the person again: the kept list at once, then a read if the last one is old.
    private func cameBack() {
        guard isOnScreen, scenePhase != .background, let person = session.user else { return }
        store.open(for: person)
        now = Date()
        Task {
            await session.answerOwedDeletion()
            await refresh(asked: false)
        }
    }

    private func refresh(asked: Bool) async {
        guard isSignedIn, !network.isOffline else { return }
        await store.refresh(asked: asked)
        now = Date()
    }

    // MARK: Signed in

    @ViewBuilder
    private var signedIn: some View {
        VStack(alignment: .leading, spacing: 16) {
            if network.isOffline {
                quietLine(store.comics == nil ? "You’re offline. Your comics show here once you connect."
                              : "Offline — showing what you had")
            } else if store.hasFailed {
                failure
            }
            if let comics = store.comics {
                if comics.isEmpty { empty } else { list(comics) }
            } else if !network.isOffline && !store.hasFailed {
                placeholders
            }
        }
    }

    private func list(_ comics: [MyComic]) -> some View {
        LazyVGrid(columns: columns, alignment: .leading, spacing: 16) {
            ForEach(comics) { comic in
                MyComicCard(comic: comic, now: now) { open(comic) }
            }
        }
        .animation(reduceMotion ? nil : .default, value: comics.map(\.id))
    }

    /// One card to a row on iPhone and at the accessibility text sizes; as many as fit on a wider screen.
    private var columns: [GridItem] {
        textSize.isAccessibilitySize
            ? [GridItem(.flexible(), alignment: .top)]
            : [GridItem(.adaptive(minimum: 300), spacing: 16, alignment: .top)]
    }

    private var empty: some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 6) {
                Text("No comics yet.")
                    .font(.title3.weight(.semibold))
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityIdentifier("myComics.empty")
                Text("Tell the Director your idea and it becomes a comic, page by page.")
            }
            .foregroundStyle(DSColor.ink)
            .fixedSize(horizontal: false, vertical: true)
            filledButton("New comic", id: "myComics.empty.new", action: onNewComic)
        }
    }

    private var failure: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Couldn’t load your comics. They’re safe.")
                .font(.headline)
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("myComics.failed")
            Button("Try again") { Task { await refresh(asked: true) } }
                .buttonStyle(.bordered)
                .tint(DSColor.ink)
                .controlSize(.large)
                .disabled(store.isReading)
                .accessibilityIdentifier("myComics.retry")
        }
    }

    /// The first read on this device: cards of the real size, so nothing jumps when the comics arrive.
    private var placeholders: some View {
        LazyVGrid(columns: columns, alignment: .leading, spacing: 16) {
            ForEach(0..<3, id: \.self) { _ in
                RoundedRectangle(cornerRadius: 14)
                    .fill(DSColor.paperRaised)
                    .frame(height: 133)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Loading your comics")
        .accessibilityIdentifier("myComics.loading")
    }

    private func quietLine(_ text: String) -> some View {
        Text(text)
            .font(.subheadline)
            .foregroundStyle(DSColor.muted)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityIdentifier("myComics.offline")
    }

    private func open(_ comic: MyComic) {
        if let openStudioPath { openStudioPath(comic.studioPath) } else { onNewComic() }
    }

    // MARK: Signed out

    private var signedOutPanel: some View {
        VStack(alignment: .leading, spacing: 16) {
            if let notice = session.signedOutNotice {
                quietLine(notice)
            }
            Text("Make comics, and keep them on every device.")
                .font(.title3)
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("myComics.signedOut")
            filledButton("Sign in", id: "myComics.signIn") {
                presentations.present(SignInLayer(reason: .myComics))
            }
        }
    }

    private func filledButton(_ title: String, id: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.headline)
                .foregroundStyle(DSColor.onInk)
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.borderedProminent)
        .tint(DSColor.ink)
        .frame(maxWidth: 480)
        .accessibilityIdentifier(id)
    }
}
