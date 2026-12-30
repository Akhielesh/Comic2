import Accessibility
import SwiftUI
import UIKit

/// R23, EXPERIENCE § 4.6.2: Search. Before typing it offers the last searches, the Studio Originals and the Library's
/// art styles, each with a cover. While typing, the comics already on the device answer at once (title, creator, style
/// and synopsis, `Kit/Library/LibrarySearch.swift`), with the series of that name over them, and after a short pause the
/// catalog adds titles from further down the Library. All of it keeps to the Library's one filter, and a line says so
/// while that is on.
/// Somebody signed in can search their own comics instead (`MyComicsSearch`), which no filter touches.
/// A link of ours in the field opens instead (`SearchEntry`). No address is searched for, sent, remembered or kept.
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
    @Environment(\.openStudioLink) private var openStudioLink
    @Environment(\.openURL) private var openURL
    @Environment(StudioLinkCheck.self) private var linkCheck: StudioLinkCheck?
    /// What the field holds. It can be an address, so only `words` goes anywhere from here.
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
    /// What VoiceOver was told last about a link, so that coming back to it says nothing.
    @State private var toldOfLink: String?
    /// Whether this root is on screen, not under a comic's page or another tab.
    @State private var isShown = false

    private static let top = "search.top"
    private var store: LibraryStore { .shared }
    private var entry: SearchEntry { SearchEntry(query) }
    /// The words looked for; none while the field holds an address.
    private var words: String { entry.words }
    private var isSignedIn: Bool { AccountSession.shared.phase == .signedIn }
    private var searchesMyComics: Bool { isSignedIn && place == .myComics }
    private var filter: LibraryFilter { LibraryFilterStore.shared.filter }
    /// Some comics are left out of what shows here.
    private var isFiltered: Bool { filter != .all && !searchesMyComics }

    var body: some View {
        comesBack(followsWords(
            GeometryReader { geometry in
                let metrics = LibraryMetrics(width: geometry.size.width, isUnderTitle: true)
                let isAddress = entry.link != nil
                ScrollViewReader { proxy in
                    ScrollView {
                        VStack(alignment: .leading, spacing: 32) {
                            if isSignedIn || (isFiltered && !isAddress) {
                                VStack(alignment: .leading, spacing: 8) {
                                    if isSignedIn { SearchPlacePicker(place: $place) }
                                    // Its button is taller than its words, which would leave a gap under them.
                                    if isFiltered && !isAddress { SearchFilterLine(onShowAll: showAll).padding(.bottom, -12) }
                                }
                                .padding(.horizontal, metrics.margin)
                            }
                            if isAddress {
                                address
                                    .padding(.horizontal, metrics.margin)
                            } else if searchesMyComics {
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
                guard entry.link == nil else { return follow() }
                // Recent stays on the device when the person signs out, so their own titles are not kept in it.
                if !searchesMyComics { store.remember(search: words) }
            }
            .libraryScreens(screen, filter: filter) { url in _ = presentations.present(ReaderLayer(url: url)) }
            .task(id: Lookup(words: words, attempt: attempt, isInLibrary: !searchesMyComics)) { await askCatalog() }
            .task(id: spokenLink) { await tellOfLink() }
            .onAppear {
                isShown = true
                bringBackWords()
                focusIfRequested()
                comeBack()
            }
            .onDisappear {
                isShown = false
                keepSearch()
                // A late answer opens nothing for somebody who has gone on.
                if isChecking { linkCheck?.stop() }
            }
        ))
    }

    /// What is typed, and where it is looked for.
    private func followsWords(_ view: some View) -> some View {
        view
            .onChange(of: query) { before, _ in
                // The comic asked about is no longer the one in the field.
                if SearchEntry(before).leadsToStudio { linkCheck?.stop() }
            }
            // The studio has opened: the link has done what it was for.
            .onChange(of: presentations.workspaceLevel != nil) { _, isOpen in
                if isOpen && entry.link != nil { query = "" }
            }
            .onChange(of: words) { _, words in
                if !searchesMyComics { keptWords = words }
            }
            // The same words, now looked for in the Library.
            .onChange(of: place) { _, _ in
                if isSignedIn, !searchesMyComics { keptWords = words }
            }
    }

    /// The tab, the connection, the person or a comic that was open: what is behind the screen has changed.
    private func comesBack(_ view: some View) -> some View {
        view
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

    /// Over a list that scrolls, iPhone keeps the field out of sight until the list is pulled down, and beside the tabs in
    /// the bar of an upright iPad it shrinks to a button. Here the field is what the tab is for, so it stays under the bar
    /// on both; a wide Mac window has room for it in its toolbar.
    private var fieldPlacement: SearchFieldPlacement {
        width == .regular && ProcessInfo.processInfo.isMacCatalystApp
            ? .automatic : .navigationBarDrawer(displayMode: .always)
    }

    private func comeBack() {
        store.noteReading()
        store.refreshIfNeeded()
    }

    private func bringBackWords() {
        guard !hasComeBack else { return }
        hasComeBack = true
        // An earlier version kept addresses like any other words.
        for past in store.recent.queries where SearchEntry(past).link != nil { store.forget(search: past) }
        if SearchEntry(keptWords).link != nil { keptWords = "" }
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
        let start = SearchStart(store.catalog, filter: filter)
        if recent.isEmpty && start.isEmpty {
            ContentUnavailableView {
                Label("Search the Library", systemImage: "magnifyingglass")
            } description: {
                Text("Type a comic’s title.").foregroundStyle(DSColor.muted)
            }
            .accessibilityIdentifier("search.empty")
        }
        if !recent.isEmpty {
            recentSearches(recent)
                .libraryReadableWidth()
                .padding(.horizontal, metrics.margin)
        }
        OpenSharedLinkRow()
            .libraryReadableWidth()
            .padding(.horizontal, metrics.margin)
        if let originals = start.originals {
            LibraryShelfRow(shelf: originals, metrics: metrics, filter: filter, place: "search/originals")
        }
        if !start.styles.isEmpty {
            styleList(start.styles, metrics)
                .padding(.horizontal, metrics.margin)
        }
    }

    private func recentSearches(_ queries: [String]) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            SearchHeading(title: "Recent")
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
                    .accessibilityInputLabels(["Remove", "Remove \(past)"])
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

    // MARK: A link in the field

    /// The comic, series or collection that a link in the field names.
    private var linkedComic: PublishedComicLink? {
        entry.link == .comic ? entry.address.flatMap { PublishedComicLink($0.value) } : nil
    }

    private var linkRow: SearchEntry.Row? {
        let isKept = linkedComic.map { OfflineLibrary.shared.state(of: $0.slug) == .kept } ?? false
        return entry.row(isOffline: ReadingConnection.now == .offline, isKept: isKept)
    }

    private var linkTrouble: String? { entry.trouble(isLeft: !isTyping) }

    /// Whether a comic of the studio's is the person's own is being asked.
    private var isChecking: Bool { entry.leadsToStudio && linkCheck?.isUnderWay == true }

    /// In the place of results: what the link opens, or why it opens nothing.
    @ViewBuilder private var address: some View {
        if let linkRow {
            SearchLinkRow(row: linkRow, isChecking: isChecking, open: follow)
                .libraryReadableWidth()
        } else if let linkTrouble {
            Text(linkTrouble)
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .libraryReadableWidth()
                .accessibilityIdentifier("search.link.validation")
        }
    }

    /// Opens what the link leads to, as the form for a shared link does.
    private func follow() {
        switch entry.link {
        case .comic:
            guard let comic = linkedComic else { return }
            isTyping = false
            guard presentations.present(ReaderLayer(url: comic.url)) else { return }
            query = ""
        case .myComics:
            guard let link = entry.link else { return }
            query = ""
            openStudioLink?(link)
        case .studio:
            // It stays in the field until the studio opens: the person may have to sign in first, and can change their mind.
            if let link = entry.link, !isChecking { openStudioLink?(link) }
        case .shared(let url):
            openURL(url.value)
            // Whoever has the link can read the comic, and the system keeps a picture of the screen the person leaves.
            query = ""
        case .other, nil:
            break
        }
    }

    private var spokenLink: String? {
        linkRow.map { [$0.title, $0.facts].compactMap { $0 }.joined(separator: ". ") } ?? linkTrouble
    }

    /// VoiceOver hears once what a link opens, as it hears how many comics there are.
    private func tellOfLink() async {
        guard let spokenLink else {
            toldOfLink = nil
            return
        }
        guard spokenLink != toldOfLink, (try? await Task.sleep(for: .milliseconds(350))) != nil else { return }
        toldOfLink = spokenLink
        AccessibilityNotification.Announcement(spokenLink).post()
    }

    // MARK: Styles

    private func columns(_ metrics: LibraryMetrics, alignment: Alignment) -> [GridItem] {
        Array(repeating: GridItem(.flexible(), spacing: 24, alignment: alignment),
              count: metrics.rowColumns(isAccessibilitySize: typeSize.isAccessibilitySize))
    }

    private func styleList(_ styles: [LibraryShelves.Style], _ metrics: LibraryMetrics) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            SearchHeading(title: "Browse by style")
            LazyVGrid(columns: columns(metrics, alignment: .top), alignment: .leading, spacing: 0) {
                ForEach(styles) { style in styleRow(style) }
            }
        }
    }

    /// A style with one comic opens that comic; a list of one would only be in the way.
    private func styleRow(_ style: LibraryShelves.Style) -> some View {
        NavigationLink(value: route(for: style)) {
            SearchRow(title: style.name,
                      facts: style.comics.count == 1 ? style.comics[0].title : LibraryComic.comicCount(style.comics.count),
                      cover: style.newest)
                .contentShape([.interaction, .hoverEffect], RoundedRectangle(cornerRadius: 10, style: .continuous))
                .hoverEffect(.highlight)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityInputLabels([style.name])
        .accessibilityIdentifier("search.style." + style.name)
    }

    private func route(for style: LibraryShelves.Style) -> LibraryRoute {
        style.comics.count == 1 ? .comic(style.comics[0].id, place: "search/style/" + style.comics[0].id)
            : .shelf(.style(style.name), filter)
    }

    // MARK: The filter

    /// "Show all comics" changes the Library's filter, so the Library shows them all too, in every window. The button
    /// goes with its line: what came of it is spoken once VoiceOver has moved on from there.
    private func showAll() {
        LibraryFilterStore.shared.showAll()
        let words = words
        // Words the catalog has not answered yet are spoken of when it has.
        guard words.isEmpty || words == answered else { return }
        Task {
            try? await Task.sleep(for: .milliseconds(350))
            guard isShown, words == self.words else { return }
            AccessibilityNotification.Announcement(words.isEmpty ? "Showing all comics" : outcome).post()
        }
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
        AccessibilityNotification.Announcement(outcome).post()
    }

    /// What there is for the words typed, as far as the comics on the device and the catalog's answer go. The series are
    /// those of the device alone, so the answer moves none of them.
    private var answer: LibraryAnswer {
        let series = LibrarySearch.series(for: words, in: store.catalog, filter: filter) { series in
            SeriesWays.way(to: series.id, filter: filter, over: presentations)
        }
        return LibraryAnswer(words: words, in: store.searchable, series: series, filter: filter,
                             titleLimit: PublicCatalog.pageSize)
    }

    /// The same for VoiceOver, once the catalog has answered or failed to.
    private var outcome: String {
        let answer = answer
        guard answer.comics.isEmpty, trouble == .unavailable else { return answer.spoken }
        return answer.series.isEmpty ? Self.unavailable : answer.spoken + ". " + Self.unavailable
    }

    private static let unavailable = "Search isn’t available right now."

    @ViewBuilder
    private func results(_ metrics: LibraryMetrics) -> some View {
        let answer = answer
        if trouble == .offline {
            LibraryOfflineLine(text: "Offline — searching the comics you had")
                .padding(.horizontal, metrics.margin)
        }
        if !answer.series.isEmpty {
            LazyVGrid(columns: columns(metrics, alignment: .top), alignment: .leading, spacing: 0) {
                ForEach(answer.series) { series in seriesRow(series) }
            }
            .padding(.horizontal, metrics.margin)
        }
        if !answer.comics.isEmpty {
            VStack(alignment: .leading, spacing: 18) {
                Text(answer.count)
                    .font(.subheadline)
                    .foregroundStyle(DSColor.muted)
                    .accessibilityIdentifier("search.count")
                LazyVGrid(columns: columns(metrics, alignment: .topLeading), alignment: .leading, spacing: 22) {
                    ForEach(LibraryShelves.items(answer.comics, in: store.catalog)) { item in
                        LibraryListRow(item: item, place: "search/results/" + item.id,
                                       coverWidth: metrics.isWide ? 96 : metrics.contentWidth * 0.24)
                    }
                }
            }
            .padding(.horizontal, metrics.margin)
        } else if answered == words && trouble != .unavailable {
            // A series of that name stands alone.
            if answer.nothing != nil { nothingFound(answer) }
        } else if trouble == nil {
            // Quiet for the first moments: the answer is usually here before the words would be read.
            SearchingLine()
                .padding(.horizontal, metrics.margin)
        }
        if trouble == .unavailable {
            LibraryTroubleNote(message: Self.unavailable) { attempt += 1 }
                .padding(.horizontal, metrics.margin)
        }
    }

    /// It leads where the series' name does everywhere. Its own page comes up over this screen, which does not leave
    /// then, so the search is kept from here.
    private func seriesRow(_ series: SeriesFind) -> some View {
        SeriesLink(series: series.id, filter: filter, spoken: series.spoken, isCollection: series.isCollection,
                   onOpen: keepSearch) { _ in
            SearchRow(title: series.title, facts: series.facts, cover: series.cover,
                      stacks: typeSize >= .accessibility3)
        }
        .accessibilityInputLabels([series.title])
        .accessibilityIdentifier("search.series." + series.id)
    }

    private func nothingFound(_ answer: LibraryAnswer) -> some View {
        ContentUnavailableView {
            Label(answer.title, systemImage: "magnifyingglass")
        } description: {
            // The system's own grey is too light for small words.
            Text(answer.advice).foregroundStyle(DSColor.muted)
        } actions: {
            Button { query = "" } label: { LibrarySecondaryLabel(title: "Clear search", systemImage: nil) }
                .buttonStyle(.plain)
                .accessibilityIdentifier("search.clear")
            if answer.nothing == .noMatch {
                Button(action: onBrowseLibrary) { LibrarySecondaryLabel(title: "Go to the Library", systemImage: nil) }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("search.browseLibrary")
            } else {
                Button(action: showAll) { LibrarySecondaryLabel(title: SearchFilterLine.showAll, systemImage: nil) }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("search.showAll")
            }
        }
    }

    /// A search that led somewhere is kept when the person moves on to a result, not only when they press Search.
    private func keepSearch() {
        guard !searchesMyComics, !words.isEmpty else { return }
        let answer = answer
        guard !answer.comics.isEmpty || !answer.series.isEmpty else { return }
        store.remember(search: words)
    }
}

/// The way to the form for a link somebody was sent. Not there while the form cannot open; under what is open over the
/// tabs it stays, so that nothing moves there.
private struct OpenSharedLinkRow: View {
    @Environment(\.shellCommandActions) private var commands
    @Environment(PresentationStack.self) private var presentations

    var body: some View {
        if commands.openSharedLink != nil || presentations.showsLayers {
            // ⌘⇧O is declared once, in AppCommands (R26).
            Button { commands.openSharedLink?() } label: {
                HStack(spacing: 12) {
                    Image(systemName: "link")
                        .foregroundStyle(DSColor.muted)
                        .accessibilityHidden(true)
                    Text("Open a shared link").multilineTextAlignment(.leading)
                    Spacer(minLength: 0)
                }
                .font(.body)
                .foregroundStyle(DSColor.ink)
                .frame(minHeight: 44)
                .contentShape([.interaction, .hoverEffect], RoundedRectangle(cornerRadius: 10, style: .continuous))
                .hoverEffect(.highlight)
            }
            .buttonStyle(.plain)
            .accessibilityInputLabels(["Open a shared link", "Open shared link", "Open link", "Link"])
            .accessibilityIdentifier("search.openShared")
        }
    }
}

/// The one result of a link: what it opens.
private struct SearchLinkRow: View {
    let row: SearchEntry.Row
    let isChecking: Bool
    let open: () -> Void

    var body: some View {
        Button(action: open) {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 14) {
                    Group {
                        if isChecking { ProgressView() } else { Image(systemName: "link").foregroundStyle(DSColor.muted) }
                    }
                    .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(row.title)
                            .font(.system(.headline, design: .serif, weight: .bold))
                            .foregroundStyle(DSColor.ink)
                        if let facts = row.facts {
                            Text(facts)
                                .font(.subheadline)
                                .foregroundStyle(DSColor.muted)
                        }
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
                .frame(minHeight: 56)
                Divider()
            }
            .contentShape([.interaction, .hoverEffect], RoundedRectangle(cornerRadius: 10, style: .continuous))
            .hoverEffect(.highlight)
        }
        .buttonStyle(.plain)
        .disabled(isChecking)
        .accessibilityElement(children: .combine)
        .accessibilityValue(isChecking ? "Looking for this comic" : "")
        .accessibilityInputLabels([row.title, "Open"])
        .accessibilityIdentifier("search.link")
    }
}

/// A name with a small cover beside it, or over it where the text is too large for that, and a line under the name: an
/// art style, or a series that was found.
private struct SearchRow: View {
    let title: String
    let facts: String
    /// From the comics already here; nothing is asked for it.
    let cover: LibraryComic?
    var stacks = false

    private static let coverSize = CGSize(width: 44, height: 66)

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Group {
                if stacks {
                    VStack(alignment: .leading, spacing: 12) {
                        art
                        words
                    }
                } else {
                    HStack(spacing: 14) {
                        art
                        words
                    }
                }
            }
            .padding(.vertical, 10)
            Divider()
        }
        .frame(minHeight: 44)
    }

    @ViewBuilder private var art: some View {
        if let cover {
            LibraryCoverArt(comic: cover, longEdge: Self.coverSize.height, alignment: .center)
                .frame(width: Self.coverSize.width, height: Self.coverSize.height)
        }
    }

    private var words: some View {
        HStack(spacing: 14) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(.system(.headline, design: .serif, weight: .bold))
                    .foregroundStyle(DSColor.ink)
                Text(facts)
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
    }
}

/// The name of a list on this tab.
struct SearchHeading: View {
    let title: String

    var body: some View {
        Text(title)
            .font(.system(.title2, design: .serif, weight: .bold))
            .foregroundStyle(DSColor.ink)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.bottom, 6)
            .accessibilityAddTraits(.isHeader)
    }
}

/// Why some comics are missing here, and the way to them. The filter is a taste and keeps nobody from anything, so the
/// words say no more than what is shown.
private struct SearchFilterLine: View {
    static let showAll = "Show all comics"
    let onShowAll: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        if typeSize.isAccessibilitySize {
            stacked
        } else {
            // Side by side they stay together, also in a wide window.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 14) {
                    words
                    button
                }
                stacked
            }
        }
    }

    private var stacked: some View {
        VStack(alignment: .leading, spacing: 0) {
            words
            button
        }
    }

    private var words: some View {
        Text("Kids-friendly comics only")
            .font(.subheadline)
            .foregroundStyle(DSColor.muted)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityIdentifier("search.filter")
    }

    private var button: some View {
        Button(action: onShowAll) {
            Text(Self.showAll)
                .font(.subheadline.weight(.semibold))
                .underline()
                .foregroundStyle(DSColor.ink)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
                .hoverEffect(.highlight)
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("search.filter.showAll")
    }
}

struct SearchingLine: View {
    var words = "Searching…"
    @State private var isShown = false

    var body: some View {
        ProgressView(words)
            .frame(maxWidth: .infinity, minHeight: 120)
            .opacity(isShown ? 1 : 0)
            .task {
                try? await Task.sleep(for: .milliseconds(600))
                if !Task.isCancelled { isShown = true }
            }
    }
}
