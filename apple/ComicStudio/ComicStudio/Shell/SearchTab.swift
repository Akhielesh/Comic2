import Accessibility
import SwiftUI
import UIKit

/// R23, EXPERIENCE § 4.6.2: Search. Before typing it offers the last searches, the Studio Originals and the Library's
/// art styles, each with a cover. While typing, the comics already on the device answer at once (title, creator, style
/// and synopsis, `Kit/Library/LibrarySearch.swift`), and after a short pause the catalog adds titles from further down
/// the Library.
/// Somebody signed in can search their own comics instead (`MyComicsSearch`).
struct SearchTab: View {
    /// Set by ⌘F and by a second tap on the tab; the tab focuses its field and clears the request.
    @Binding var focusRequested: Bool
    let onBrowseLibrary: () -> Void
    @Environment(PresentationStack.self) private var presentations
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.shellScrollToTopRequests) private var scrollToTopRequests
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.horizontalSizeClass) private var width
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var query = ""
    /// The words typed for the Library, which a window that comes back still has (EXPERIENCE § 2.8). What somebody
    /// looks for among their own comics is never kept.
    @SceneStorage("search.words") private var keptWords = ""
    @State private var hasComeBack = false
    @State private var place = SearchPlace.library
    @State private var isSearching = false
    @FocusState private var isTyping: Bool
    @State private var screen = LibraryScreen()
    /// The query the catalog has answered, or failed to.
    @State private var answered = ""
    @State private var trouble: LibraryTrouble?
    @State private var attempt = 0
    /// Whether this root is on screen, not under a comic's page or another tab.
    @State private var isShown = false

    private static let top = "search.top"
    private var store: LibraryStore { .shared }
    private var words: String { LibrarySearch.tidy(query) }
    private var isSignedIn: Bool { AccountSession.shared.phase == .signedIn }
    private var searchesMyComics: Bool { isSignedIn && place == .myComics }

    var body: some View {
        GeometryReader { geometry in
            let metrics = LibraryMetrics(width: geometry.size.width, isUnderTitle: true)
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: 32) {
                        if isSignedIn {
                            SearchPlacePicker(place: $place)
                                .padding(.horizontal, metrics.margin)
                        }
                        if searchesMyComics {
                            MyComicsSearch(words: words) { query = "" }
                                .padding(.horizontal, metrics.margin)
                        } else if words.isEmpty {
                            beforeTyping(metrics)
                        } else {
                            results(metrics)
                        }
                    }
                    // The bar leaves 12 points under the field already.
                    .padding(.top, 4)
                    .padding(.bottom, 32)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .id(Self.top)
                }
                .scrollDismissesKeyboard(.immediately)
                .onChange(of: scrollToTopRequests) { _, _ in
                    withAnimation(reduceMotion ? nil : .default) {
                        proxy.scrollTo(Self.top, anchor: .top)
                    }
                }
            }
        }
        .background(DSColor.paper.ignoresSafeArea())
        .tint(DSColor.ink)
        .navigationTitle("Search")
        // Under a field that always shows, iOS opens a large title collapsed and drops the whole screen by a line at the
        // next change of layout. In the bar the title takes no line, and the covers start higher.
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $query, isPresented: $isSearching, placement: fieldPlacement, prompt: "Search comics")
        .dsSearchFocused($isTyping)
        .autocorrectionDisabled()
        .onSubmit(of: .search) {
            // Recent stays on the device when the person signs out, so their own titles are not kept in it.
            if !searchesMyComics { store.remember(search: words) }
        }
        .libraryScreens(screen) { url in _ = presentations.present(ReaderLayer(url: url)) }
        .task(id: Lookup(words: words, attempt: attempt, isInLibrary: !searchesMyComics)) { await askCatalog() }
        .onAppear {
            isShown = true
            bringBackWords()
            focusIfRequested()
            comeBack()
        }
        .onDisappear {
            isShown = false
            keepSearch()
        }
        .onChange(of: words) { _, words in
            if !searchesMyComics { keptWords = words }
        }
        // The same words, now looked for in the Library.
        .onChange(of: place) { _, _ in
            if isSignedIn, !searchesMyComics { keptWords = words }
        }
        // While a comic's page still covers the field, the request waits for the root to come back.
        .onChange(of: focusRequested) { _, _ in
            if isShown { focusIfRequested() }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { comeBack() }
        }
        // The connection is back, which counts as a return: one more try. Coming back to this screen tries by itself.
        .onChange(of: NetworkStatus.shared.isOffline) { _, isOffline in
            if !isOffline && isShown && trouble != nil { attempt += 1 }
        }
        // Signed out, or somebody else: the titles the last person was looking for go with them.
        .onChange(of: AccountSession.shared.user?.id) { _, _ in
            if place == .myComics {
                place = .library
                query = ""
            }
        }
        .onChange(of: presentations.showsLayers) { _, showsLayers in
            // The reader has closed: a comic's page says where it stopped.
            if !showsLayers { store.noteReading() }
        }
    }

    /// Over a list that scrolls, iPhone keeps the field out of sight until the list is pulled down. Here the field is
    /// what the tab is for, so it stays under the title, also on a large iPhone held sideways; a wide iPad or Mac window
    /// shows it in its bar anyway.
    private var fieldPlacement: SearchFieldPlacement {
        width == .regular && UIDevice.current.userInterfaceIdiom != .phone
            ? .automatic : .navigationBarDrawer(displayMode: .always)
    }

    private func comeBack() {
        store.noteReading()
        store.refreshIfNeeded()
    }

    private func bringBackWords() {
        guard !hasComeBack else { return }
        hasComeBack = true
        if WindowRestoration.isOn, query.isEmpty { query = keptWords }
    }

    private func focusIfRequested() {
        guard focusRequested else { return }
        focusRequested = false
        isSearching = true
        // The search stays on when scrolling puts the keyboard away.
        isTyping = true
    }

    // MARK: Before typing

    @ViewBuilder
    private func beforeTyping(_ metrics: LibraryMetrics) -> some View {
        // More may be kept from an earlier version.
        let recent = Array(store.recent.queries.prefix(RecentSearches.limit))
        let styles = LibraryShelves.styles(in: store.catalog.comics)
        if recent.isEmpty && store.catalog.isEmpty {
            ContentUnavailableView {
                Label("Search the Library", systemImage: "magnifyingglass")
            } description: {
                Text("Type a comic’s title.")
            }
            .accessibilityIdentifier("search.empty")
        }
        if !recent.isEmpty {
            recentSearches(recent)
                .libraryReadableWidth()
                .padding(.horizontal, metrics.margin)
        }
        if !store.catalog.originals.isEmpty {
            LibraryShelfRow(shelf: LibraryShelf(kind: .originals, title: "Studio Originals",
                                                items: store.catalog.originals.map { .init(comic: $0) }),
                            metrics: metrics, place: "search/originals")
        }
        if !styles.isEmpty {
            styleList(styles, metrics)
                .padding(.horizontal, metrics.margin)
        }
    }

    private func recentSearches(_ queries: [String]) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            heading("Recent")
            ForEach(queries, id: \.self) { past in
                HStack(spacing: 0) {
                    Button { query = past } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "clock.arrow.circlepath")
                                .foregroundStyle(DSColor.muted)
                                .accessibilityHidden(true)
                            Text(past).multilineTextAlignment(.leading)
                            Spacer(minLength: 0)
                        }
                        .font(.body)
                        .foregroundStyle(DSColor.ink)
                        .frame(minHeight: 44)
                        .contentShape([.interaction, .hoverEffect], RoundedRectangle(cornerRadius: 10, style: .continuous))
                        .hoverEffect(.highlight)
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint("Searches again.")
                    .accessibilityAction(named: "Remove") { store.forget(search: past) }
                    Button { store.forget(search: past) } label: {
                        Image(systemName: "xmark")
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(DSColor.muted)
                            .frame(width: 44, height: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Remove \(past)")
                }
                Divider()
            }
            Button { store.forgetSearches() } label: {
                Text("Clear recent searches")
                    .font(.subheadline.weight(.semibold))
                    .underline()
                    .foregroundStyle(DSColor.ink)
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityInputLabels(["Clear recent", "Clear recent searches"])
            .accessibilityIdentifier("search.clearRecent")
        }
    }

    private func columns(_ metrics: LibraryMetrics, alignment: Alignment) -> [GridItem] {
        Array(repeating: GridItem(.flexible(), spacing: 24, alignment: alignment),
              count: metrics.rowColumns(isAccessibilitySize: typeSize.isAccessibilitySize))
    }

    private func styleList(_ styles: [LibraryShelves.Style], _ metrics: LibraryMetrics) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            heading("Browse by style")
            LazyVGrid(columns: columns(metrics, alignment: .top), alignment: .leading, spacing: 0) {
                ForEach(styles) { style in styleRow(style) }
            }
        }
    }

    private static let styleCover = CGSize(width: 44, height: 66)

    /// A style with one comic opens that comic; a list of one would only be in the way.
    private func styleRow(_ style: LibraryShelves.Style) -> some View {
        NavigationLink(value: route(for: style)) {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 14) {
                    // From the comics already here; nothing is asked for it.
                    if let comic = style.newest {
                        LibraryCoverArt(comic: comic, longEdge: Self.styleCover.height, alignment: .center)
                            .frame(width: Self.styleCover.width, height: Self.styleCover.height)
                    }
                    VStack(alignment: .leading, spacing: 2) {
                        Text(style.name)
                            .font(.system(.headline, design: .serif, weight: .bold))
                            .foregroundStyle(DSColor.ink)
                        Text(style.comics.count == 1 ? style.comics[0].title : LibraryComic.comicCount(style.comics.count))
                            .font(.subheadline)
                            .foregroundStyle(DSColor.muted)
                    }
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.right")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(DSColor.muted)
                        .accessibilityHidden(true)
                }
                .padding(.vertical, 10)
                Divider()
            }
            .frame(minHeight: 44)
            .contentShape([.interaction, .hoverEffect], RoundedRectangle(cornerRadius: 10, style: .continuous))
            .hoverEffect(.highlight)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
    }

    private func route(for style: LibraryShelves.Style) -> LibraryRoute {
        style.comics.count == 1 ? .comic(style.comics[0].id, place: "search/style/" + style.comics[0].id)
            : .shelf(.style(style.name), .all)
    }

    private func heading(_ title: String) -> some View {
        Text(title)
            .font(.system(.title2, design: .serif, weight: .bold))
            .foregroundStyle(DSColor.ink)
            .padding(.bottom, 6)
            .accessibilityAddTraits(.isHeader)
    }

    // MARK: Results

    private struct Lookup: Equatable {
        let words: String
        let attempt: Int
        let isInLibrary: Bool
    }

    /// Reads the catalog's titles once the typing pauses, then says how many comics there are.
    private func askCatalog() async {
        guard !searchesMyComics else { return }
        let words = words
        // Coming back from a result, the answer is still here.
        guard words != answered || trouble != nil else { return }
        // Until the catalog answers this time, nothing is known: "No comics match" would be a guess.
        trouble = nil
        answered = ""
        guard !words.isEmpty else { return }
        try? await Task.sleep(for: .milliseconds(350))
        guard !Task.isCancelled else { return }
        // One letter would list half the Library; the comics on the device answer it.
        let problem = words.count > 1 ? await store.findTitles(words) : nil
        guard !Task.isCancelled else { return }
        trouble = problem
        answered = words
        let count = LibrarySearch.results(for: words, in: store.searchable).count
        AccessibilityNotification.Announcement(count == 0 ? noMatch : LibraryComic.comicCount(count)).post()
    }

    private var noMatch: String { "No comics match “\(words)”." }

    @ViewBuilder
    private func results(_ metrics: LibraryMetrics) -> some View {
        let comics = LibrarySearch.results(for: words, in: store.searchable)
        if trouble == .offline {
            LibraryOfflineLine(text: "Offline — searching the comics you had")
                .padding(.horizontal, metrics.margin)
        }
        if !comics.isEmpty {
            VStack(alignment: .leading, spacing: 18) {
                Text(LibraryComic.comicCount(comics.count))
                    .font(.subheadline)
                    .foregroundStyle(DSColor.muted)
                    .accessibilityIdentifier("search.count")
                LazyVGrid(columns: columns(metrics, alignment: .topLeading), alignment: .leading, spacing: 22) {
                    ForEach(comics) { comic in
                        LibraryListRow(item: .init(comic: comic), place: "search/results/" + comic.id,
                                       coverWidth: metrics.isWide ? 96 : metrics.contentWidth * 0.24)
                    }
                }
            }
            .padding(.horizontal, metrics.margin)
        } else if answered == words && trouble != .unavailable {
            nothingFound
        } else if trouble == nil {
            // Quiet for the first moments: the answer is usually here before the words would be read.
            SearchingLine()
                .padding(.horizontal, metrics.margin)
        }
        if trouble == .unavailable {
            LibraryTroubleNote(message: "Search isn’t available right now.") { attempt += 1 }
                .padding(.horizontal, metrics.margin)
        }
    }

    private var nothingFound: some View {
        ContentUnavailableView {
            Label(noMatch, systemImage: "magnifyingglass")
        } description: {
            Text("Try a title, a style, or a word from the story.")
        } actions: {
            Button { query = "" } label: { LibrarySecondaryLabel(title: "Clear search", systemImage: nil) }
                .buttonStyle(.plain)
                .accessibilityIdentifier("search.clear")
            Button(action: onBrowseLibrary) { LibrarySecondaryLabel(title: "Go to the Library", systemImage: nil) }
                .buttonStyle(.plain)
                .accessibilityIdentifier("search.browseLibrary")
        }
    }

    /// A search that led somewhere is kept when the person moves on to a result, not only when they press Search.
    private func keepSearch() {
        guard !searchesMyComics, !words.isEmpty,
              !LibrarySearch.results(for: words, in: store.searchable).isEmpty else { return }
        store.remember(search: words)
    }
}

struct SearchingLine: View {
    @State private var isShown = false

    var body: some View {
        ProgressView("Searching…")
            .frame(maxWidth: .infinity, minHeight: 120)
            .opacity(isShown ? 1 : 0)
            .task {
                try? await Task.sleep(for: .milliseconds(600))
                if !Task.isCancelled { isShown = true }
            }
    }
}
