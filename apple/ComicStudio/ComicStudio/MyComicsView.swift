import SwiftUI

/// EXPERIENCE § 2.2, § 4.5 and § 4.6.19: My comics. Signed in, the person's comics, what needs them first; a tap opens one
/// in the studio. Signed out, one sentence, Sign in, and a comic made in the studio to look into. Either way the comics
/// already on this device follow (R70), and the top bar carries the account and New comic, which opens the workspace on
/// the studio's own start (R72).
struct MyComicsView: View {
    let onNewComic: () -> Void
    @State private var session = AccountSession.shared
    @State private var store = MyComicsStore.shared
    @State private var network = NetworkStatus.shared
    @State private var library = LibraryStore.shared
    @SceneStorage("myComics.filter") private var filter: MyComicsFilter = .all
    /// Who chose it, by their account's id.
    @SceneStorage("myComics.filter.owner") private var filterOwner = ""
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
                if isSignedIn, filter.isOffered(count: store.comics?.count ?? 0) { filterMenu }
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
        .onChange(of: session.user?.id) { _, person in
            if person == nil {
                filter = .all
                filterOwner = ""
            }
            cameBack()
        }
        .onChange(of: network.isOffline) { _, offline in
            guard !offline else { return }
            store.retryCovers()
            cameBack()
        }
        .dsHaptic(.filterChosen, trigger: filter)
        // Back from the studio or a sheet: what changed there shows here.
        .onChange(of: presentations.showsLayers) { _, shows in if !shows { cameBack() } }
    }

    // MARK: Reading

    /// The screen is in front of the person again: the kept list at once, then a read if the last one is old.
    private func cameBack() {
        guard isOnScreen, scenePhase != .background, let person = session.user else { return }
        filter = filter.kept(by: filterOwner, for: person.id)
        filterOwner = person.id
        store.open(for: person)
        now = Date()
        Task {
            // Two servers: the one that knows of a deletion may still be waking, and the list does not wait for it.
            async let owed: Void = session.answerOwedDeletion()
            await refresh(asked: false)
            await owed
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
                let shown = comics.filter(filter.includes)
                if comics.isEmpty {
                    empty
                } else if shown.isEmpty {
                    nothingMatches
                } else {
                    list(shown)
                }
            } else if !network.isOffline && !store.hasFailed {
                placeholders
            }
        }
    }

    private func list(_ comics: [MyComic]) -> some View {
        LazyVGrid(columns: columns, alignment: .leading, spacing: 16) {
            ForEach(comics) { comic in
                MyComicCard(comic: comic, now: now, isOffline: network.isOffline,
                            onOpen: { open(comic, on: $0) }, onRead: read)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityRotor("Needs you", entries: comics.filter(\.needsYou), entryLabel: \.title)
        .animation(reduceMotion ? nil : .default, value: comics.map(\.id))
    }

    /// One card to a row on iPhone and at the accessibility text sizes; as many as fit on a wider screen.
    private var columns: [GridItem] {
        textSize.isAccessibilitySize
            ? [GridItem(.flexible(), alignment: .top)]
            : [GridItem(.adaptive(minimum: 300), spacing: 16, alignment: .top)]
    }

    private var filterMenu: some View {
        Menu {
            Picker("Filter", selection: $filter) {
                ForEach(MyComicsFilter.allCases) { choice in
                    Text(choice.title).tag(choice)
                }
            }
        } label: {
            Image(systemName: filter == .all ? "line.3.horizontal.decrease.circle"
                                             : "line.3.horizontal.decrease.circle.fill")
                .imageScale(.large)
        }
        .accessibilityLabel("Filter")
        .accessibilityValue(filter.title)
        .accessibilityHint("Changes which comics show.")
        .accessibilityIdentifier("myComics.filter")
    }

    private var nothingMatches: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(filter.nothing)
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("myComics.filter.nothing")
            Button("Show all") { filter = .all }
                .buttonStyle(.bordered)
                .tint(DSColor.ink)
                .controlSize(.large)
                .accessibilityIdentifier("myComics.filter.showAll")
        }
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

    /// The first read on this device: the card itself with its words greyed out, so it is the right size at every text
    /// size and nothing jumps when the comics arrive.
    private var placeholders: some View {
        LazyVGrid(columns: columns, alignment: .leading, spacing: 16) {
            ForEach(0..<3, id: \.self) { _ in
                MyComicCard(comic: Self.sample, now: now, onOpen: { _ in }, onRead: { _ in })
            }
        }
        .redacted(reason: .placeholder)
        .allowsHitTesting(false)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Loading your comics")
        .accessibilityIdentifier("myComics.loading")
    }

    private static let sample = MyComic(id: "sample", name: "The title of a comic", updatedAt: Date(),
                                        pages: 4, drawn: 2, attention: .plan)

    private func quietLine(_ text: String) -> some View {
        Text(text)
            .font(.subheadline)
            .foregroundStyle(DSColor.muted)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityIdentifier("myComics.offline")
    }

    private func open(_ comic: MyComic, on task: StudioPath.Task?) {
        if let openStudioPath { openStudioPath(comic.studioPath(on: task)) } else { onNewComic() }
    }

    private func read(_ link: URL) {
        presentations.present(ReaderLayer(url: link))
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
            if let comic = library.catalog.originals.first { original(comic) }
        }
    }

    /// EXPERIENCE § 2.2: what comes out of the studio, for someone who has not made anything yet.
    private func original(_ comic: LibraryComic) -> some View {
        Button {
            library.opened(comic)
            read(comic.link)
        } label: {
            let isLarge = textSize.isAccessibilitySize
            let layout = isLarge
                ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12))
                : AnyLayout(HStackLayout(alignment: .center, spacing: 16))
            let width: CGFloat = comic.isLandscape ? (isLarge ? 210 : 132) : (isLarge ? 140 : 84)
            let height = comic.isLandscape ? width * 2 / 3 : width * 1.5
            layout {
                LibraryCoverArt(comic: comic, longEdge: max(width, height), alignment: .topLeading)
                    .frame(width: width, height: height)
                VStack(alignment: .leading, spacing: 4) {
                    Text(comic.title)
                        .font(.system(.headline, design: .serif, weight: .bold))
                        .foregroundStyle(DSColor.ink)
                    Text("Made in the Studio")
                        .font(.subheadline)
                        .foregroundStyle(DSColor.muted)
                }
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
            }
            .padding(12)
            .frame(maxWidth: 480, alignment: .leading)
            .background(DSColor.paperRaised, in: RoundedRectangle(cornerRadius: 14))
            .contentShape(RoundedRectangle(cornerRadius: 14))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(comic.title + ". Made in the Studio.")
        .accessibilityHint("Opens the reader.")
        .accessibilityInputLabels([comic.title, "Read"])
        .accessibilityIdentifier("myComics.original")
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
