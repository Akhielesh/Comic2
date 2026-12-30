import SwiftUI

/// EXPERIENCE § 2.2, § 4.5 and § 4.6.19: My comics, under a masthead like the Library's. Signed in, the person's comics,
/// what needs them first; a tap opens one in the studio. Signed out, one sentence, Sign in, and a comic made in the studio
/// to look into. Either way the comics already on this device follow (R70), and the top bar carries New comic, which asks
/// for the story and leads to the studio (§ 2.6), and the account, in the same corner as in the Library.
struct MyComicsView: View {
    let onNewComic: () -> Void
    /// How many new comics were begun in this window. Each is to be in sight here once the studio closes.
    var newComics = 0
    @State private var session = AccountSession.shared
    @State private var store = MyComicsStore.shared
    @State private var network = NetworkStatus.shared
    @State private var library = LibraryStore.shared
    @State private var notice = ShortNotice()
    @SceneStorage("myComics.filter") private var filter: MyComicsFilter = .all
    /// Who chose it, by their account's id.
    @SceneStorage("myComics.filter.owner") private var filterOwner = ""
    @State private var filterChoices = 0
    @State private var isOnScreen = false
    /// The comic at the top of the screen; nil at the top of the page.
    @State private var topComic: String?
    /// The comic opened last from here, which keeps its place until the person leaves the list or changes it.
    @State private var held: HeldComic?
    @State private var showsBarTitle = false
    /// Reads asked for here that have gone on for longer than a moment.
    @State private var slowReads = 0
    @State private var showsSlowRead = false
    @AccessibilityFocusState private var isOnAwayLine: Bool
    /// When the edit times were last worked out: with the list, not on a clock of its own.
    @State private var now = Date()
    @Environment(\.shellScrollToTopRequests) private var scrollToTopRequests
    @Environment(\.openStudioPath) private var openStudioPath
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var textSize
    @Environment(\.scenePhase) private var scenePhase
    @Environment(PresentationStack.self) private var presentations

    private static let title = "My comics"
    private static let top = "myComics.top"

    private var isSignedIn: Bool { session.phase == .signedIn }

    var body: some View {
        followsChanges(
            GeometryReader { geometry in
                let metrics = LibraryMetrics(width: geometry.size.width)
                // The masthead has gone when it is above this: the lower edge of the bar.
                let edge = geometry.frame(in: .global).minY
                ScrollViewReader { proxy in
                    ScrollView {
                        VStack(alignment: .leading, spacing: 32) {
                            VStack(alignment: .leading, spacing: 16) {
                                masthead(edge: edge)
                                if isSignedIn { signedIn } else { signedOutPanel.libraryReadableWidth() }
                            }
                            .id(Self.top)
                            OnThisDeviceSection()
                        }
                        .padding(.horizontal, metrics.margin)
                        .padding(.top, 4)
                        .padding(.bottom, 32)
                        // Under the title at every width: more cards fit side by side in a wider window.
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .modifier(KeptPlace("myComics.place", top: $topComic, first: shown.first?.id,
                                        owner: session.user?.id ?? "", isReady: isSignedIn && !shown.isEmpty,
                                        // The place of an earlier launch would hide the new comic above it.
                                        isThere: { id in newComics == 0 && shown.contains { $0.id == id } }))
                    .refreshable {
                        held = nil
                        await refresh(asked: true)
                    }
                    .onChange(of: scrollToTopRequests) { _, _ in
                        withAnimation(reduceMotion ? nil : .default) {
                            proxy.scrollTo(Self.top, anchor: .top)
                        }
                    }
                    // Under the studio, which is on its way up.
                    .onChange(of: newComics, initial: true) { _, count in
                        guard count > 0 else { return }
                        filter = filter.takingNewComics
                        held = nil
                        proxy.scrollTo(Self.top, anchor: .top)
                    }
                }
            }
            .background(DSColor.paper.ignoresSafeArea())
            .showsNotices(notice)
            .deletesComics()
            .keepsOffline()
            .navigationTitle(Self.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                // The masthead says it until it has scrolled away.
                ToolbarItem(placement: .principal) {
                    Text(Self.title)
                        .font(.headline)
                        .foregroundStyle(DSColor.ink)
                        .opacity(showsBarTitle ? 1 : 0)
                        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: showsBarTitle)
                        .accessibilityHidden(true)
                }
                ToolbarItemGroup(placement: .topBarTrailing) {
                    if isSignedIn, filter.isOffered(count: store.comics?.count ?? 0) { filterMenu }
                    Button(action: onNewComic) {
                        Image(systemName: "plus")
                            .imageScale(.large)
                    }
                    .accessibilityLabel("New comic")
                    .accessibilityHint("Asks what your story is about.")
                    .accessibilityInputLabels(["New comic", "Plus", "Add"])
                    .accessibilityIdentifier("myComics.newComic")
                    // Last, so it stays in the corner whatever stands beside it.
                    AccountAvatarButton()
                }
            }
            .navigationDestination(for: OnDeviceComicRoute.self) { route in
                ReaderView(comicID: route.id)
            }
            .onAppear {
                isOnScreen = true
                cameBack()
            }
            .onDisappear {
                isOnScreen = false
                // The studio over the list is not a way out of it.
                if !presentations.showsLayers { held = nil }
            }
        )
    }

    /// The person, the connection and the filter change, or the list comes back into sight.
    private func followsChanges(_ view: some View) -> some View {
        view
            .onChange(of: scenePhase) { _, phase in if phase == .active { cameBack() } }
            .onChange(of: session.user?.id) { _, person in
                held = nil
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
            .onChange(of: filter) { _, _ in held = nil }
            .dsHaptic(.filterChosen, trigger: filterChoices)
            .onChange(of: slowReads > 0) { _, _ in placeSlowRead() }
            .onChange(of: topComic == nil) { _, _ in placeSlowRead() }
            // Back from the studio or a sheet: what changed there shows here.
            .onChange(of: presentations.showsLayers) { _, shows in if !shows { cameBack() } }
    }

    // MARK: Reading

    /// The screen is in front of the person again: the kept list at once, then a read if the last one is old or the
    /// studio was open.
    private func cameBack() {
        guard isOnScreen, scenePhase != .background, let person = session.user else { return }
        filter = filter.kept(by: filterOwner, for: person.id)
        filterOwner = person.id
        store.open(for: person)
        now = Date()
        // Under another screen there is nobody to show a newer list to; it is read when that screen closes. The first
        // list is not left for then.
        let reads = !presentations.showsLayers || store.comics == nil
        Task {
            // Two servers: the one that knows of a deletion may still be waking, and the list does not wait for it.
            async let owed: Void = session.answerOwedDeletion()
            if reads { await refresh(asked: false) }
            await owed
        }
    }

    private func refresh(asked: Bool) async {
        guard isSignedIn, !network.isOffline else { return }
        let slow = Task {
            try await Task.sleep(for: .seconds(QuietRetry.progressGrace))
            slowReads += 1
        }
        await store.refresh(asked: asked, isInFront: !presentations.showsLayers)
        slow.cancel()
        if case .success = await slow.result { slowReads -= 1 }
        now = Date()
        // Only a list that may say what happens now can tell of a comic that is being drawn.
        if store.isCurrent, let comics = store.comics {
            StudioRunFollower.shared.look(through: comics, readAt: store.lastRead)
        }
    }

    /// The line about a slow read comes and goes only while the list is at its top. Further down it would move the comics
    /// under the thumb, and nobody would see why.
    private func placeSlowRead() {
        if topComic == nil { showsSlowRead = slowReads > 0 }
    }

    /// The Library's masthead, at the top of the page. Like the system's own large titles it stops growing before the
    /// text under it does, and leaves the first screen to the comics.
    private func masthead(edge: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 7) {
            MastheadTitle(Self.title)
                .dynamicTypeSize(...DynamicTypeSize.accessibility1)
                .accessibilityIdentifier("myComics.masthead")
            Rectangle().fill(DSColor.ink).frame(height: 2)
        }
        .onGeometryChange(for: Bool.self) { $0.frame(in: .global).maxY < edge } action: { showsBarTitle = $0 }
    }

    // MARK: Signed in

    /// The comics the filter takes, and the one just opened where it was.
    private var shown: [MyComic] {
        guard let comics = store.comics else { return [] }
        let shown = comics.filter(filter.includes)
        return held?.holding(in: shown, of: comics) ?? shown
    }

    @ViewBuilder
    private var signedIn: some View {
        VStack(alignment: .leading, spacing: 16) {
            if let line = store.awayLine { awayLine(line) }
            if network.isOffline {
                quietLine(store.comics == nil ? "You’re offline. Your comics show here once you connect."
                              : "Offline — showing what you had")
            } else if store.hasFailed {
                failure
            } else if showsSlowRead, store.comics != nil {
                quietLine("Reconnecting…", id: "myComics.reconnecting")
                    .transition(.opacity)
            }
            if let comics = store.comics {
                let shown = shown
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
        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: store.awayLine)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: showsSlowRead)
    }

    /// EXPERIENCE § 7.1: what happened meanwhile, for ten seconds. It does not go while VoiceOver reads it, nor while the
    /// list is scrolled down, where taking a line away would move the comics.
    private func awayLine(_ line: String) -> some View {
        let isSeen = isOnScreen && !presentations.showsLayers && topComic == nil
        let mayGo = isSeen && !isOnAwayLine
        return Text(line)
            .font(.subheadline)
            .foregroundStyle(DSColor.muted)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityFocused($isOnAwayLine)
            .accessibilityIdentifier("myComics.away")
            .transition(.opacity)
            .task(id: mayGo) { if mayGo { await store.showAwayLine() } }
    }

    private func list(_ comics: [MyComic]) -> some View {
        LazyVGrid(columns: columns, alignment: .leading, spacing: 16) {
            ForEach(comics) { comic in
                MyComicCard(comic: comic, now: now, isOffline: network.isOffline,
                            onOpen: { open(comic, on: $0) },
                            onRead: { reading in
                                held = HeldComic(comic.id, in: shown)
                                switch reading {
                                case .published(let link): read(link)
                                case .own: presentations.read(own: comic, from: .myComics) { open(comic, on: .read) }
                                }
                            })
            }
        }
        .scrollTargetLayout()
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
            Picker("Filter", selection: Binding(get: { filter }, set: { choose($0) })) {
                ForEach(MyComicsFilter.allCases) { choice in
                    Text(choice.title).tag(choice)
                }
            }
        } label: {
            Image(systemName: filter == .all ? "line.3.horizontal.decrease.circle"
                                             : "line.3.horizontal.decrease.circle.fill")
                .imageScale(.large)
        }
        // iOS 27 leaves out the value of a menu in a bar, so its name says the choice.
        .accessibilityLabel("Filter, \(filter.title)")
        .accessibilityInputLabels(["Filter"])
        .accessibilityHint("Changes which comics show.")
        .accessibilityIdentifier("myComics.filter")
    }

    private func choose(_ choice: MyComicsFilter) {
        guard choice != filter else { return }
        filter = choice
        filterChoices += 1
    }

    private var nothingMatches: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(filter.nothing)
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("myComics.filter.nothing")
            Button { choose(.all) } label: { LibrarySecondaryLabel(title: "Clear filter", systemImage: nil) }
                .buttonStyle(.plain)
                .accessibilityIdentifier("myComics.filter.showAll")
        }
    }

    private var empty: some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 6) {
                Text("No comics yet.")
                    .font(.system(.title2, design: .serif, weight: .bold))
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
        VStack(alignment: .leading, spacing: 8) {
            Text("Couldn’t load your comics. They’re safe.")
                .font(.headline)
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("myComics.failed")
            Button { Task { await refresh(asked: true) } } label: {
                LibrarySecondaryLabel(title: "Try again", systemImage: nil)
            }
            .buttonStyle(.plain)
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

    private func quietLine(_ text: String, id: String = "myComics.offline") -> some View {
        Text(text)
            .font(.subheadline)
            .foregroundStyle(DSColor.muted)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityIdentifier(id)
    }

    private func open(_ comic: MyComic, on task: StudioPath.Task?) {
        held = HeldComic(comic.id, in: shown)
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
                    Text("Made in Comic Studio")
                        .font(.subheadline)
                        .foregroundStyle(DSColor.muted)
                }
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
            }
            .padding(12)
            .frame(maxWidth: 480, alignment: .leading)
            .background(DSColor.paperRaised, in: RoundedRectangle(cornerRadius: 14))
            .contentShape([.interaction, .hoverEffect], RoundedRectangle(cornerRadius: 14))
            .hoverEffect(.highlight)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(comic.title + ". Made in Comic Studio.")
        .accessibilityHint("Opens the reader.")
        .accessibilityInputLabels([comic.title, "Read"])
        .accessibilityIdentifier("myComics.original")
    }

    private func filledButton(_ title: String, id: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
        }
        .buttonStyle(InkButtonStyle())
        .frame(maxWidth: 480)
        .accessibilityIdentifier(id)
    }
}
