import SwiftUI
import UIKit

/// The Library, the app's first screen: the published comics on shelves, drawn at once from the copy kept on the
/// device and brought up to date behind it (EXPERIENCE § 2.3 and 4.6.1). It is the root of the shell's Library stack,
/// which owns the navigation stack and keeps its path; `Kit/Library` decides what is on the shelves.
@MainActor
struct DreamStreamLibrary: View {
    let onOpen: (URL) -> Void
    let onPaste: () -> Void
    let onCreate: () -> Void
    /// From the first-run card: the sign-in sheet with its reason, then a new comic.
    let onGetStarted: () -> Void
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.shellScrollToTopRequests) private var scrollToTopRequests
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.horizontalSizeClass) private var width
    @Environment(PresentationStack.self) private var presentations
    @State private var screen = LibraryScreen()
    @Bindable private var filters = LibraryFilterStore.shared
    /// What is at the top of the screen; nil at the masthead.
    @State private var place: LibraryPlace?
    /// Whether what is kept offline comes first. Each window has its own, for one that comes on screen moves nothing in
    /// another.
    @State private var offlineShelf = OfflineShelfChoice()

    private var store: LibraryStore { .shared }
    private var firstRun: FirstRunCardStore { .shared }
    private var session: AccountSession { .shared }
    private var filter: LibraryFilter { filters.filter }
    /// The first-run card asks for a sign-in too, and one of them at a time is enough.
    private var showsFirstRun: Bool { firstRun.isShown && session.signedOutNotice == nil }

    var body: some View {
        GeometryReader { geometry in
            let metrics = LibraryMetrics(width: geometry.size.width)
            ScrollViewReader { proxy in
                ScrollView {
                    // Every shelf is a child of this one stack: `KeptPlace` finds the shelf at the top among them.
                    VStack(alignment: .leading, spacing: 32) {
                        VStack(alignment: .leading, spacing: 12) {
                            LibraryMasthead(filter: $filters.filter, onPaste: onPaste, onCreate: onCreate,
                                            isInCorner: !hasTabBarOnTop)
                            if let notice = session.signedOutNotice {
                                LibrarySignedOutNote(message: notice, onSignIn: signIn)
                                    .transition(.opacity)
                            }
                            if store.showsKeptCopyOffline { LibraryOfflineLine() }
                            InstalledCopyLine()
                        }
                        .padding(.horizontal, metrics.margin)
                        // The first comic stands closer to the masthead than the shelves do to one another.
                        .padding(.bottom, -16)
                        .id(LibraryPlace.top)
                        if showsFirstRun {
                            FirstRunCard(metrics: metrics, onStart: getStarted, onDismiss: endFirstRun)
                                .padding(.horizontal, metrics.margin)
                                .transition(.opacity)
                                .id(LibraryPlace.firstRun)
                        }
                        catalog(metrics, height: geometry.size.height)
                    }
                    .scrollTargetLayout()
                    .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: session.signedOutNotice)
                    .padding(.bottom, 32)
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .modifier(KeptPlace("library.place", top: $place, first: .top, isReady: !store.catalog.isEmpty))
                .refreshable { await refresh() }
                .dsOnScrolledByHand(orTouched: true) { decideOfflineShelf { $0.isTouched() } }
                .overlay(alignment: .top) { statusBarPaper(height: geometry.safeAreaInsets.top) }
                // R21: tapping the Library tab while it shows its root scrolls back to the masthead.
                .onChange(of: scrollToTopRequests) { _, _ in
                    withAnimation(reduceMotion ? nil : .default) {
                        proxy.scrollTo(LibraryPlace.top, anchor: .top)
                    }
                }
            }
        }
        .background(DSColor.paper.ignoresSafeArea())
        .tint(DSColor.ink)
        .navigationTitle("Library")
        .toolbar(.hidden, for: .navigationBar)
        .libraryScreens(screen, filter: filter, open: onOpen)
        .dsHaptic(.filterChosen, trigger: filters.choices)
        .onAppear(perform: comeBack)
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                comeBack()
                Task { await filters.askAgain() }
            }
        }
        .onChange(of: presentations.showsLayers) { _, showsLayers in
            // The reader has closed: Continue reading shows where it stopped, and a comic that is there now is not
            // featured under it as well.
            if !showsLayers {
                store.noteReading()
                chooseWhatComesFirst()
                ReadingSyncStore.shared.refresh(.comingBack)
            }
        }
        .onChange(of: OfflineLibrary.shared.isOffline) { _, isOffline in
            decideOfflineShelf { $0.learns(isOffline: isOffline) }
        }
        .onChange(of: session.phase, initial: true) { _, phase in firstRun.meet(phase) }
    }

    private func endFirstRun() {
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.25)) { firstRun.end() }
    }

    private func getStarted() {
        endFirstRun()
        onGetStarted()
    }

    private func signIn() {
        presentations.present(SignInLayer(reason: .account))
    }

    /// Whether the system's tab bar is along the top: in a wide iPad or Mac window, from iPadOS 18 on. Everywhere else it
    /// is at the bottom (`AppShell`).
    private var hasTabBarOnTop: Bool {
        guard #available(iOS 18.0, macCatalyst 18.0, *) else { return false }
        return width == .regular && UIDevice.current.userInterfaceIdiom != .phone
    }

    /// Paper behind the clock and the battery. This page has no navigation bar to stand behind them, so its covers
    /// would run straight under them. Where the tab bar is up there too, the top edge stays the system's.
    @ViewBuilder
    private func statusBarPaper(height: CGFloat) -> some View {
        if !hasTabBarOnTop {
            DSColor.paper
                .frame(height: height)
                .offset(y: -height)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
        }
    }

    private func comeBack() {
        store.noteReading()
        chooseWhatComesFirst()
        store.refreshIfNeeded()
        ReadingSyncStore.shared.refresh(.comingBack)
    }

    /// The Library comes on screen. What is chosen now stays while the person looks at it.
    private func chooseWhatComesFirst() {
        store.chooseFeatured()
        decideOfflineShelf { $0.comesOnScreen(isOffline: OfflineLibrary.shared.isOffline) }
    }

    private func decideOfflineShelf(_ change: (inout OfflineShelfChoice) -> Void) {
        var next = offlineShelf
        change(&next)
        if next != offlineShelf { offlineShelf = next }
    }

    private func refresh() async {
        CoverImageLoader.shared.forgetMissing()
        ReadingSyncStore.shared.refresh(.pull)
        await store.refresh()
    }

    /// Try again keeps the pages already loaded, and with them the person's place.
    private func tryAgain() async {
        CoverImageLoader.shared.forgetMissing()
        await store.refresh(keepingLaterPages: true)
    }

    // MARK: The shelves

    @ViewBuilder
    private func catalog(_ metrics: LibraryMetrics, height: CGFloat) -> some View {
        let featured = store.featured
        let shelves = LibraryShelves.home(store.catalog, reading: store.reading, finishedAt: store.finishedAt,
                                          featured: featured?.id, filter: filter,
                                          offline: offlineShelf.isShown ? store.keptOffline : [], now: Date())
        // What can be read without a connection, and the comic someone is in the middle of, come before the one the
        // Library features (EXPERIENCE § 2.2).
        ForEach(shelves.filter(\.kind.opensReader), id: \.place) { shelf in row(shelf, metrics, height) }
        if let featured {
            LibraryHero(comic: featured, metrics: metrics, hasFilledControl: !showsFirstRun,
                        isShort: LibraryMetrics.isShort(height: height))
                .padding(.horizontal, metrics.margin)
                .id(LibraryPlace.featured)
        }
        // What is said about the Originals follows them.
        ForEach(shelves.filter { $0.kind == .originals }, id: \.place) { shelf in row(shelf, metrics, height) }
        if let trouble = store.originalsTrouble, !store.showsKeptCopyOffline {
            LibraryTroubleNote(message: trouble == .offline ? offlineMessage : "Studio Originals couldn’t load.",
                               retry: tryAgain)
                .padding(.horizontal, metrics.margin)
        }
        ForEach(shelves.filter { !$0.kind.opensReader && $0.kind != .originals }, id: \.place) { shelf in
            row(shelf, metrics, height)
        }
        if store.catalog.members.isEmpty && !store.hasAnswered {
            LibrarySkeleton(metrics: metrics)
        } else if featured == nil && shelves.isEmpty && store.originalsTrouble == nil && store.membersTrouble == nil {
            nothingToShow
                .padding(.horizontal, metrics.margin)
        }
        membersEnd
            .padding(.horizontal, metrics.margin)
    }

    private var offlineMessage: String { "You’re offline. Connect to see the Library." }

    @ViewBuilder
    private func row(_ shelf: LibraryShelf, _ metrics: LibraryMetrics, _ height: CGFloat) -> some View {
        if shelf.kind == .community {
            VStack(alignment: .leading, spacing: 14) {
                Text(shelf.title)
                    .font(.system(.title2, design: .serif, weight: .bold))
                    .foregroundStyle(DSColor.ink)
                    .accessibilityAddTraits(.isHeader)
                LibraryGrid(items: shelf.items, metrics: metrics, place: "home/community")
            }
            .padding(.horizontal, metrics.margin)
        } else {
            LibraryShelfRow(shelf: shelf, metrics: metrics, filter: filter, place: "home/\(shelf.kind.name)",
                            screen: height)
        }
    }

    @ViewBuilder
    private var membersEnd: some View {
        if store.membersTrouble == .unavailable {
            LibraryTroubleNote(message: "Community comics couldn’t load.", retry: tryAgain)
        } else if store.laterPageTrouble != nil {
            LibraryTroubleNote(message: "The next comics couldn’t be loaded. Your place is saved.") {
                await store.loadMore()
            }
        } else if store.catalog.nextOffset != nil {
            Button {
                Task { await store.loadMore() }
            } label: {
                LibrarySecondaryLabel(title: store.isLoadingMore ? "Loading comics…" : "Load more comics",
                                      systemImage: nil)
            }
            .buttonStyle(.plain)
            .disabled(store.isLoadingMore)
            .frame(maxWidth: .infinity)
            .accessibilityIdentifier("library.loadMore")
        }
    }

    @ViewBuilder
    private var nothingToShow: some View {
        if filter == .kidsFriendly && !store.catalog.isEmpty {
            ContentUnavailableView {
                Label("No kids-friendly comics yet.", systemImage: "books.vertical")
            } actions: {
                Button { filters.filter = .all } label: { LibrarySecondaryLabel(title: "Clear filter", systemImage: nil) }
                    .buttonStyle(.plain)
            }
        } else if store.hidesEverything {
            ContentUnavailableView {
                Label("Every comic here is hidden.", systemImage: "eye.slash")
            } description: {
                Text("To bring them back, open Account › Hidden comics.")
            }
        } else {
            ContentUnavailableView("No published comics yet", systemImage: "books.vertical")
        }
    }
}

extension LibraryShelf.Kind {
    /// Tells one shelf's covers from another's on the same screen.
    var name: String {
        switch self {
        case .offline: return "offline"
        case .continueReading: return "continue"
        case .originals: return "originals"
        case .new: return "new"
        case .kidsFriendly: return "kids"
        case .community: return "community"
        case .series(let id): return "series-" + id
        case .style(let style): return "style-" + style
        }
    }
}

/// Where the Library can stand. One type for everything in its stack, so that the system can say what is at the top.
private enum LibraryPlace: Codable, Hashable {
    case top, firstRun, featured
    case shelf(LibraryShelf.Kind)
}

private extension LibraryShelf {
    var place: LibraryPlace { .shelf(kind) }
}
