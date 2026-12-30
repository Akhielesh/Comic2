import SwiftUI

/// The page of a series or a collection, in the reader's own screen (EXPERIENCE § 2.7): what it is about, one button for
/// where the person goes on, and its issues or stories with how far they are in each (`SeriesPlan`). A comic opens in a
/// reader over this page, so Close comes back to it. A long press on one offers what its cover in the Library does
/// (`SetIssueActions`), and More keeps all of them offline (`SetKeepAllItem`).
struct PublishedSetPage: View {
    let page: PublishedSet
    let link: PublishedComicLink
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(PresentationStack.self) private var presentations
    @Environment(OfflineAsk.self) private var offlineAsk: OfflineAsk?
    @State private var now = ReleaseClock.now
    @State private var blockAsk = BlockAsk()
    @State private var notice = ShortNotice()
    /// The issue that was hidden or whose creator was blocked last, while Undo is offered for it.
    @State private var justHidden: HiddenComics.Entry?

    private var kind: String { page.isCollection ? "collection" : "series" }

    /// What tells that the creator is blocked: everything in a set is of one creator, and an unlisted set is not in the
    /// block's own list.
    private var blockedSlug: String? {
        let blocked = BlockedCreatorsStore.shared.blocking.ids
        return ([page.slug] + page.issues.map(\.slug)).first(where: blocked.contains)
    }

    private var plan: SeriesPlan {
        // The reader over this page writes the places down; the page looks at them again when that reader has gone, and
        // when one in another window has.
        _ = presentations.layers.entries.count
        _ = LibraryStore.shared.reading
        let places = ReadingPlaceStore()
        let account = ReadingSyncStore.shared
        return SeriesPlan(page.issues, isCollection: page.isCollection, showsUpcoming: page.showsUpcoming,
                          hidden: HiddenComicsStore.shared.ids, isBlocked: blockedSlug != nil, now: now) { issue in
            guard !page.leavesNoTrace else { return nil }
            return ReadingMark(record: places.record(for: issue.slug), earlierPage: places.plainPage(for: issue.slug),
                               account: account.place(in: issue.slug), lastPage: issue.pages)
        }
    }

    var body: some View {
        let plan = plan
        PublishedPageFrame(
            card: PublishedPageCard(slug: page.slug, title: page.title, cover: page.cover, isLandscape: page.isLandscape),
            facts: SeriesPlan.facts(isCollection: page.isCollection, count: plan.count, rating: page.rating),
            more: page.issueLine, about: page.about
        ) {
            if let start = plan.start {
                Button { open(start.issue) } label: {
                    LibraryPrimaryLabel(title: start.title, systemImage: "book", fillsWidth: true)
                }
                .buttonStyle(.plain)
                .keyboardShortcut(.defaultAction)
                .accessibilityHint("Opens the reader.")
                .accessibilityInputLabels([start.title, "Read", "Start"])
                .accessibilityIdentifier("set.start")
            } else if let words = plan.nothingToRead {
                Text(words)
                    .font(.headline)
                    .foregroundStyle(DSColor.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("set.nothing")
            }
        } below: { library in
            rows(plan.rows, library)
                .padding(.horizontal, library.margin)
            if let note = page.note {
                words(from: note)
                    .libraryReadableWidth()
                    .padding(.horizontal, library.margin)
            }
        }
        .toolbar {
            ToolbarItem(placement: .primaryAction) { moreMenu(plan.rows) }
        }
        .modifier(SetIssuesHeard(rows: plan.rows))
        .overlay(alignment: .bottom) { notes }
        .blocksCreators(blockAsk, showsModal: false)
        .awaitsRelease(page.issues.compactMap(\.arrives).filter { $0 > now }.min(), now: $now)
    }

    private func rows(_ rows: [SeriesPlan.Row], _ library: LibraryMetrics) -> some View {
        let columns = Array(repeating: GridItem(.flexible(), spacing: 28, alignment: .top),
                            count: library.rowColumns(isAccessibilitySize: typeSize.isAccessibilitySize))
        return LazyVGrid(columns: columns, alignment: .leading, spacing: 24) {
            ForEach(rows) { row in
                SetIssueRow(row: row, coverWidth: min(120, library.rowCoverWidth), leavesNoTrace: page.leavesNoTrace,
                            actions: actions(for: row)) { open(row.issue) }
            }
        }
    }

    /// Nil for one that is still to come: there is nothing to do with it yet.
    private func actions(for row: SeriesPlan.Row) -> SetIssueActions? {
        let issue = row.issue
        guard !row.isUpcoming, let comic = LibraryStore.shared.comic(issue.slug) ?? issue.comic else { return nil }
        return SetIssueActions(comic: comic, leavesNoTrace: page.leavesNoTrace, presentations: presentations,
                               offlineAsk: offlineAsk, blockAsk: blockAsk, read: { open(issue) },
                               copied: { notice.show("Link copied") }, hide: { hide(issue) },
                               blocked: { showBlocked(issue) })
    }

    private func hide(_ issue: SetIssue) {
        let entry = HiddenComics.Entry(id: issue.slug, title: issue.title)
        withAnimation(reduceMotion ? nil : .default) {
            HiddenComicsStore.shared.hide(entry)
            justHidden = entry
        }
        HiddenComicNotice.announce(entry)
    }

    /// Its creator is blocked, and every issue has left with them.
    private func showBlocked(_ issue: SetIssue) {
        withAnimation(reduceMotion ? nil : .default) {
            justHidden = HiddenComics.Entry(id: issue.slug, title: issue.title)
        }
        HiddenComicNotice.announceBlocked()
    }

    private var notes: some View {
        VStack(spacing: 8) {
            if let words = notice.words { NoticeCapsule(words: words) }
            if let justHidden, HiddenComicsStore.shared.isHidden(justHidden.id) {
                HiddenComicNotice(comic: justHidden) { self.justHidden = nil }
                    .transition(.opacity)
            }
            OfflineNoteRoom()
        }
        .padding(16)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: notice.words)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: justHidden)
    }

    private func words(from note: PublishedSet.Note) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(note.heading)
                .font(.system(.title3, design: .serif, weight: .bold))
                .accessibilityAddTraits(.isHeader)
            Text(note.text)
                .font(.body)
                .lineSpacing(3)
                .accessibilityIdentifier("set.note")
        }
        .foregroundStyle(DSColor.ink)
        .multilineTextAlignment(.leading)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// In a reader over this page. The reader under it goes on with the comic it is already reading.
    private func open(_ issue: SetIssue) {
        guard let url = DreamStreamHosts.publicComicLink(issue.slug) else { return }
        // The issue's own way back here, and its next issue, need no other read of the series.
        HeldSets.shared.keep(page, for: link)
        // Continue reading has it then, as a comic that is opened anywhere else.
        if !page.leavesNoTrace, issue.isOut(at: now),
           let comic = LibraryStore.shared.comic(issue.slug) ?? issue.comic { LibraryStore.shared.opened(comic) }
        if !presentations.closeReader(backTo: issue.slug, isReading: true) {
            presentations.present(ReaderLayer(url: url, collection: page.isCollection ? page : nil))
        }
    }

    private func moreMenu(_ rows: [SeriesPlan.Row]) -> some View {
        Menu {
            if !page.leavesNoTrace {
                SetKeepAllItem(page: page, issues: rows.map(\.issue), now: now, ask: offlineAsk)
            }
            PublishedPageShare(slug: page.slug, title: page.title, cover: page.cover, link: link) {
                Label("Share", systemImage: "square.and.arrow.up")
            }
            Button {
                presentations.present(ReportLayer(subject: ReportSubject(slug: page.slug, title: page.title),
                                                  title: "Report this \(kind)"))
            } label: {
                Label("Report this \(kind)", systemImage: "flag")
            }
            .accessibilityHint("Tells DreamStream what’s wrong with it.")
            .accessibilityIdentifier("set.report")
            // Each of its comics offers Block; once they are out of sight only this page is left to take it back.
            if let blockedSlug, let action = BlockAction(slug: blockedSlug, title: page.title, ask: blockAsk,
                                                         presentations: presentations, blocked: {}), action.isUnblock {
                BlockMenuItem(action: action)
            }
        } label: {
            Label("More", systemImage: DSSymbol.more)
        }
        .accessibilityHint(page.leavesNoTrace ? "Share or report this \(kind)."
                               : "Keep offline, share or report this \(kind).")
        .accessibilityIdentifier("set.more")
    }
}

/// An issue or a story: its cover, which one it is, its title, how far the person is in it or when it arrives, and
/// whether it is kept offline.
private struct SetIssueRow: View {
    let row: SeriesPlan.Row
    let coverWidth: CGFloat
    let leavesNoTrace: Bool
    let actions: SetIssueActions?
    let open: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    /// Nothing is said about an issue of which nothing may stay here.
    private var offline: OfflineState { leavesNoTrace ? .notKept : OfflineLibrary.shared.state(of: row.id) }

    var body: some View {
        if let actions {
            button
                .accessibilityActions { actions.spoken }
                .contextMenu {
                    actions.menu
                } preview: {
                    LibraryCoverPreview(comic: PublishedPageCard(row.issue).comic, showsCoverOnly: true)
                }
        } else {
            button
        }
    }

    private var button: some View {
        let layout = typeSize >= .accessibility3
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12))
            : AnyLayout(HStackLayout(alignment: .top, spacing: 14))
        return Button(action: open) {
            layout {
                LibraryCoverArt(comic: PublishedPageCard(row.issue).comic, longEdge: coverWidth * 1.5,
                                alignment: .topLeading)
                    .frame(width: coverWidth, height: row.issue.isLandscape ? coverWidth * 2 / 3 : coverWidth * 1.5)
                VStack(alignment: .leading, spacing: 4) {
                    Text(row.label)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(DSColor.muted)
                    if hasTitle {
                        Text(row.issue.title)
                            .font(.system(.headline, design: .serif, weight: .bold))
                            .foregroundStyle(DSColor.ink)
                    }
                    markedState
                        .font(.subheadline)
                        .foregroundStyle(DSColor.muted)
                }
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .contentShape([.interaction, .hoverEffect], RoundedRectangle(cornerRadius: 10, style: .continuous))
            .hoverEffect(.highlight)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(spoken)
        .accessibilityHint(row.isUpcoming ? "Shows when it comes out." : "Opens the reader.")
        .accessibilityInputLabels([row.label, row.issue.title])
        .accessibilityIdentifier("set.issue.\(row.issue.number)")
    }

    /// The series does not say when.
    private static let undated = "Still to come"

    /// One without a title of its own is named by its number alone.
    private var hasTitle: Bool { row.issue.title != row.label }

    /// The mark stands before the words, and at the accessibility text sizes under them.
    @ViewBuilder private var markedState: some View {
        if typeSize.isAccessibilitySize {
            state
            offlineMark
        } else {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                offlineMark
                state
            }
        }
    }

    /// The Library's mark for a comic that is kept; before that how much of it has come, or that it waits.
    @ViewBuilder private var offlineMark: some View {
        switch offline {
        case .notKept, .unfinished: EmptyView()
        case .kept: Image(systemName: "arrow.down.circle.fill").foregroundStyle(DSColor.ink)
        case .downloading(let done, let total, .allowed):
            DownloadRing(fraction: Double(done) / Double(max(1, total)), showsStop: false)
                // It stands on the line as the marks do.
                .alignmentGuide(.firstTextBaseline) { $0.height * 0.83 }
        case .downloading: Image(systemName: "clock").foregroundStyle(DSColor.ink)
        }
    }

    @ViewBuilder private var state: some View {
        switch row.state {
        case .unread: if let facts = row.issue.facts { Text(facts) }
        case .read:
            // The Library's mark; the space does not break, so it never stands alone at the end of a line.
            Text(Image(systemName: "checkmark.circle")).foregroundStyle(DSColor.ink)
                + Text(row.issue.facts.map { "\u{00A0}" + $0 } ?? "")
        case .begun(let place): Text(place)
        case .upcoming(let release): Text(release.map { ReleaseWords($0).arrives } ?? Self.undated)
        }
    }

    private var spoken: String {
        let state: String?
        switch row.state {
        case .unread: state = row.issue.facts
        case .read: state = [row.issue.facts, "Already read"].compactMap { $0 }.joined(separator: ". ")
        case .begun(let place): state = place
        case .upcoming(let release): state = release.map { ReleaseWords($0).spokenArrival } ?? Self.undated
        }
        return [row.label, hasTitle ? row.issue.title : nil, state, OfflineWords.spokenMark(offline)]
            .compactMap { $0 }.joined(separator: ", ")
    }
}

extension PresentationStack {
    /// The page of a series or a collection, in a reader over what is shown. Two of them never pile up: when this
    /// reader was opened from that page, it goes back to it.
    func showSeries(_ slug: String) {
        guard !closeReader(backTo: slug), let url = DreamStreamHosts.publicComicLink(slug) else { return }
        present(ReaderLayer(url: url))
    }
}

// MARK: The frame of a page without a comic

/// What such a page shows of a cover: the picture and the title, as the Library's own views draw them.
struct PublishedPageCard: Equatable {
    let comic: LibraryComic

    init(slug: String, title: String, cover: URL?, isLandscape: Bool) {
        comic = LibraryComic(id: slug, link: DreamStreamHosts.publicComicLink(slug) ?? DreamStreamHosts.comics,
                             title: title, rating: "", cover: cover, isLandscape: isLandscape)
    }

    init(_ issue: SetIssue) {
        self.init(slug: issue.slug, title: issue.title, cover: issue.cover, isLandscape: issue.isLandscape)
    }
}

/// Shares the page's own link, without a page or an edition in it, under its title and its cover.
struct PublishedPageShare<Label: View>: View {
    let slug: String
    let title: String
    let cover: URL?
    let link: PublishedComicLink
    @ViewBuilder let label: () -> Label

    var body: some View {
        let card = PublishedPageCard(slug: slug, title: title, cover: cover, isLandscape: false)
        ComicShareLink(link: DreamStreamHosts.publicComicLink(slug) ?? link.url, title: title,
                       cover: CoverImageLoader.shared.inMemory(card.comic), label: label)
    }
}

/// A page of the reader's screen that is no comic, laid out as a comic's own page in the Library: the cover on a band of
/// its colours, under it or beside it the title, what can be done and the words about it, and the rest below. The bar
/// takes over the title once the heading has scrolled away.
struct PublishedPageFrame<Controls: View, Below: View>: View {
    let card: PublishedPageCard
    var overline: String?
    var facts: String?
    var more: String?
    var about: String?
    @ViewBuilder let controls: () -> Controls
    @ViewBuilder let below: (LibraryMetrics) -> Below

    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ScaledMetric(relativeTo: .headline) private var controlsWidth: CGFloat = 420
    @State private var scroll = ComicPageScroll()
    @State private var titleIsGone = false

    var body: some View {
        GeometryReader { geometry in
            let library = LibraryMetrics(width: geometry.size.width)
            let layout = ComicPageMetrics(library, height: geometry.size.height, isLandscape: card.comic.isLandscape,
                                          isAccessibilitySize: typeSize.isAccessibilitySize)
            ScrollView {
                VStack(alignment: .leading, spacing: 32) {
                    heading(layout)
                        .padding(.horizontal, library.margin)
                    below(library)
                }
                .padding(.top, ComicPageMetrics.topSpace)
                .padding(.bottom, 32)
                .frame(maxWidth: .infinity, alignment: .leading)
                .onGeometryChange(for: CGFloat.self) { page in
                    max(-1_200, page.frame(in: .named(ComicPageScroll.space)).minY)
                } action: { top in
                    scroll.top = top
                }
            }
            .coordinateSpace(.named(ComicPageScroll.space))
            .background(alignment: .topLeading) {
                ComicPageBand(comic: card.comic, layout: layout, library: library, insets: geometry.safeAreaInsets,
                              scroll: scroll)
            }
        }
        .background(DSColor.paper.ignoresSafeArea())
        .toolbar {
            ToolbarItem(placement: .principal) {
                Text(card.comic.title)
                    .font(.headline)
                    .lineLimit(1)
                    .foregroundStyle(DSColor.ink)
                    .dynamicTypeSize(...DynamicTypeSize.xLarge)
                    .opacity(titleIsGone ? 1 : 0)
                    .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: titleIsGone)
                    .accessibilityHidden(true)
            }
        }
    }

    private func heading(_ layout: ComicPageMetrics) -> some View {
        let arrangement = layout.isSideBySide
            ? AnyLayout(HStackLayout(alignment: .top, spacing: ComicPageMetrics.gap))
            : AnyLayout(VStackLayout(alignment: .leading, spacing: 20))
        let edge: HorizontalAlignment = layout.isCentred ? .center : .leading
        return arrangement {
            LibraryCoverArt(comic: card.comic, longEdge: layout.longEdge,
                            alignment: layout.isSideBySide ? .topLeading : .bottom)
                .frame(width: layout.cover.width, height: layout.cover.height)
                // One shadow for the cover, and none for the letters on it.
                .compositingGroup()
                .shadow(color: DSColor.readerNight.opacity(0.22), radius: 14, x: 0, y: 10)
                .frame(maxWidth: layout.isCentred ? .infinity : nil)
            VStack(alignment: edge, spacing: 20) {
                title(layout, edge)
                VStack(alignment: edge, spacing: 10) { controls() }
                    .frame(maxWidth: layout.isSideBySide ? controlsWidth : .infinity,
                           alignment: layout.isCentred ? .center : .leading)
                // At the largest text they would push the button off the screen.
                if typeSize.isAccessibilitySize { factLines(layout, edge) }
                if let about {
                    ComicSynopsis(text: about, mayCut: layout.isCentred)
                        .libraryReadableWidth()
                }
            }
            .frame(maxWidth: .infinity, alignment: layout.isCentred ? .center : .leading)
        }
    }

    private func title(_ layout: ComicPageMetrics, _ edge: HorizontalAlignment) -> some View {
        VStack(alignment: edge, spacing: 6) {
            if let overline {
                Text(overline)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(DSColor.ink)
                    .accessibilityIdentifier("publishedPage.overline")
            }
            Text(card.comic.title)
                .font(.system(layout.isSideBySide ? .largeTitle : .title, design: .serif, weight: .bold))
                .foregroundStyle(DSColor.ink)
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier("publishedPage.title")
                .onGeometryChange(for: Bool.self) { title in
                    title.frame(in: .named(ComicPageScroll.space)).maxY < 0
                } action: { isGone in
                    titleIsGone = isGone
                }
            if !typeSize.isAccessibilitySize { factLines(layout, edge) }
        }
        .multilineTextAlignment(layout.isCentred ? .center : .leading)
        .fixedSize(horizontal: false, vertical: true)
    }

    @ViewBuilder
    private func factLines(_ layout: ComicPageMetrics, _ edge: HorizontalAlignment) -> some View {
        if facts != nil || more != nil {
            VStack(alignment: edge, spacing: 2) {
                if let facts { Text(facts).accessibilityIdentifier("publishedPage.facts") }
                if let more { Text(more) }
            }
            .font(.subheadline)
            .foregroundStyle(DSColor.muted)
            .multilineTextAlignment(layout.isCentred ? .center : .leading)
            .fixedSize(horizontal: false, vertical: true)
        }
    }
}
