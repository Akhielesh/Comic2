import SwiftUI

/// A comic before it is read: its cover, Read, what it is about, its pages, rating and languages. Share and the rest are
/// in the bar, so the story starts near the top. It draws at once from the card the Library has; the languages come from
/// the published comic itself.
struct LibraryComicPage: View {
    let id: String
    let filter: LibraryFilter
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(LibraryScreen.self) private var screen
    @Environment(PresentationStack.self) private var presentations
    @Environment(OfflineAsk.self) private var offlineAsk: OfflineAsk?
    @Environment(\.openLibraryComic) private var open
    @Environment(\.startComicLike) private var startComicLike
    @OpenComicWindow private var openInNewWindow
    @State private var problem: PublishedComicError?
    @State private var attempt = 0

    private var store: LibraryStore { .shared }
    private var place: String { "page/" + id }
    private var details: ComicDetails? { store.details[id] }

    /// The comic was taken down: there is nothing to read or to share.
    private var isGone: Bool { problem == .inactive }

    /// The Library's card, or, for a page brought back after its comic left the kept copy, the published comic's own.
    private var comic: LibraryComic? {
        if let known = store.comic(id) { return known }
        guard let details, let link = DreamStreamHosts.publicComicLink(id) else { return nil }
        let comic = LibraryComic(id: id, link: link, title: details.title, summary: details.summary,
                                 rating: details.rating ?? "", pages: details.pages,
                                 readsRightToLeft: details.readsRightToLeft)
        return comic.isListable ? comic : nil
    }

    var body: some View {
        GeometryReader { geometry in
            let metrics = LibraryMetrics(width: geometry.size.width)
            ScrollView {
                VStack(alignment: .leading, spacing: 32) {
                    if let comic {
                        about(comic, metrics, height: geometry.size.height)
                            .padding(.horizontal, metrics.margin)
                        if let related = LibraryShelves.related(to: comic, in: store.catalog, filter: filter) {
                            LibraryShelfRow(shelf: LibraryShelf(kind: .new, title: related.title, items: related.items),
                                            metrics: metrics, place: "related/" + id)
                        }
                    } else if let problem {
                        unavailable(problem)
                            .padding(.horizontal, metrics.margin)
                    } else {
                        ProgressView("Opening the comic…")
                            .frame(maxWidth: .infinity, minHeight: 240)
                    }
                }
                .padding(.vertical, 16)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .background(DSColor.paper.ignoresSafeArea())
        .tint(DSColor.ink)
        .navigationTitle(comic?.title ?? "Comic")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.visible, for: .navigationBar)
        .toolbar {
            // The page's own heading is the title; the bar's would repeat it.
            ToolbarItem(placement: .principal) {
                Color.clear.frame(width: 1, height: 1).accessibilityHidden(true)
            }
            if let comic, !isGone {
                ToolbarItem(placement: .primaryAction) {
                    LibraryShareLink(comic: comic)
                        .accessibilityLabel("Share")
                        .accessibilityIdentifier("comic.share")
                }
            }
            ToolbarItem(placement: .primaryAction) {
                if let comic { more(comic) }
            }
        }
        .task(id: attempt) { await loadDetails() }
        // The connection is back, which counts as a return: what the page still lacks is read once more.
        .onChange(of: NetworkStatus.shared.isOffline) { _, isOffline in
            if !isOffline && details == nil { attempt += 1 }
        }
    }

    private func loadDetails() async {
        guard details == nil, let address = DreamStreamHosts.publicComicLink(id),
              let link = PublishedComicLink(address.absoluteString) else { return }
        do {
            let loaded = try await ComicDetails.load(link)
            store.keep(loaded, for: id)
            problem = nil
        } catch {
            guard !Task.isCancelled else { return }
            problem = error as? PublishedComicError ?? .temporarilyUnavailable
            if problem == .inactive || problem == .denied { store.forgetPlace(in: id) }
        }
    }

    private func more(_ comic: LibraryComic) -> some View {
        let actions = LibraryComicActions(comic: comic, place: place, screen: screen, open: open,
                                          presentations: presentations, offlineAsk: offlineAsk,
                                          openWindow: openInNewWindow, startLike: startComicLike)
        return Menu {
            if !isGone {
                actions.windowItem
                Button { screen.copyLink(to: comic) } label: { Label("Copy link", systemImage: "link") }
                actions.startLikeThisItem
                Divider()
            }
            ComicSafetyItems(safety: actions.safety)
        } label: {
            Label("More", systemImage: "ellipsis.circle")
        }
        .accessibilityHint(isGone ? "Report or hide this comic."
                            : openInNewWindow == nil ? "Copy the link, report or hide this comic."
                            : "Open it in a new window, copy the link, report or hide this comic.")
        .accessibilityIdentifier("comic.more")
    }

    // MARK: The page

    private func about(_ comic: LibraryComic, _ metrics: LibraryMetrics, height: CGFloat) -> some View {
        // An iPhone SE is this short: the smaller cover keeps Read on its screen under a long title.
        let isShort = height < 600
        let isLandscape = comic.isOriginal && comic.isLandscape
        let sideBySide = metrics.isWide && !typeSize.isAccessibilitySize
        let coverWidth = sideBySide
            ? metrics.pageCoverWidth(isLandscape: isLandscape, height: height)
            : min(metrics.contentWidth, isLandscape ? 520 : (isShort ? 200 : 236))
        let layout = sideBySide
            ? AnyLayout(HStackLayout(alignment: .top, spacing: 36))
            : AnyLayout(VStackLayout(alignment: .leading, spacing: 22))
        return layout {
            LibraryCoverArt(comic: comic, longEdge: isLandscape ? coverWidth : coverWidth * 1.5,
                            alignment: sideBySide ? .topLeading : .bottom)
                .frame(width: coverWidth, height: isLandscape ? coverWidth * 2 / 3 : coverWidth * 1.5)
                .libraryZoomSource(comic, place: place)
                .frame(maxWidth: sideBySide ? nil : .infinity)
            VStack(alignment: .leading, spacing: 20) {
                heading(comic)
                if isGone {
                    Text("This comic is no longer available.")
                        .font(.headline)
                        .foregroundStyle(DSColor.ink)
                        .fixedSize(horizontal: false, vertical: true)
                } else {
                    actions(comic)
                }
                if !comic.summary.isEmpty {
                    Text(comic.summary)
                        .font(.body)
                        .foregroundStyle(DSColor.ink)
                        .lineSpacing(3)
                        .fixedSize(horizontal: false, vertical: true)
                        .libraryReadableWidth()
                }
                facts(comic)
                    .libraryReadableWidth()
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func heading(_ comic: LibraryComic) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(comic.title)
                .font(.system(.largeTitle, design: .serif, weight: .bold))
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier("comic.title")
            Text(comic.creator.map { "By " + $0 } ?? "Made in Comic Studio")
                .font(.subheadline)
                .foregroundStyle(DSColor.muted)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    /// Read first, then the others beside it, in a row under it, or each on a line of its own, as the width allows.
    /// "Continue from page 12" leaves no room beside it on iPhone.
    private func actions(_ comic: LibraryComic) -> some View {
        let savedPage = store.reading.unfinishedPage(of: comic)
        return VStack(alignment: .leading, spacing: 10) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 10) {
                    readButton(comic, savedPage: savedPage)
                    otherWaysToRead(comic, savedPage: savedPage)
                }
                VStack(alignment: .leading, spacing: 10) {
                    readButton(comic, savedPage: savedPage)
                    HStack(spacing: 10) { otherWaysToRead(comic, savedPage: savedPage) }
                }
                VStack(alignment: .leading, spacing: 10) {
                    readButton(comic, savedPage: savedPage)
                    otherWaysToRead(comic, savedPage: savedPage)
                }
            }
            KeepOfflineControl(comic: comic)
        }
    }

    private func readButton(_ comic: LibraryComic, savedPage: Int?) -> some View {
        Button { screen.read(comic, from: place, open: open) } label: {
            LibraryPrimaryLabel(title: savedPage.map { "Continue from page \($0)" } ?? "Read", systemImage: "book")
        }
        .buttonStyle(.plain)
        .accessibilityHint("Opens the reader.")
        .accessibilityInputLabels(["Read", "Continue"])
        .accessibilityIdentifier("comic.read")
    }

    /// Read to me once the comic is known to have words to read; until then its place is kept, so nothing moves when it
    /// comes. Then Start over, for a comic that was started.
    @ViewBuilder
    private func otherWaysToRead(_ comic: LibraryComic, savedPage: Int?) -> some View {
        if details?.readsAloud == true {
            Button {
                screen.read(comic, from: place, open: open)
                ReadToMeRequest.shared.ask(for: comic.id, in: presentations)
            } label: {
                readToMeLabel
            }
            .buttonStyle(.plain)
            .accessibilityHint("Opens the reader and reads the comic aloud.")
            .accessibilityInputLabels(["Read to me", "Read aloud"])
            .accessibilityAddTraits(.startsMediaSession)
            .accessibilityIdentifier("comic.readToMe")
        } else if details == nil && problem == nil {
            readToMeLabel.hidden()
        }
        if savedPage != nil {
            Button { screen.read(comic, from: place, startingOver: true, open: open) } label: {
                LibrarySecondaryLabel(title: "Start over", systemImage: "arrow.counterclockwise")
            }
            .buttonStyle(.plain)
            .accessibilityHint("Opens the comic at its cover.")
        }
    }

    private var readToMeLabel: some View {
        LibrarySecondaryLabel(title: "Read to me", systemImage: "speaker.wave.2.fill")
    }

    // MARK: Facts

    private struct Fact: Identifiable {
        let name: String
        let value: String
        var id: String { name }
    }

    private func facts(for comic: LibraryComic) -> [Fact] {
        var facts: [Fact] = []
        if let pages = comic.pages ?? details?.pages, pages > 0 {
            facts.append(Fact(name: "Length", value: LibraryComic.pageCount(pages)))
        }
        facts.append(Fact(name: "Rating", value: "Rated " + comic.rating))
        if let style = comic.style { facts.append(Fact(name: "Style", value: style)) }
        if let languages = details?.languages, !languages.isEmpty {
            facts.append(Fact(name: languages.count == 1 ? "Language" : "Languages",
                              value: languages.joined(separator: ", ")))
        }
        if comic.readsRightToLeft || details?.readsRightToLeft == true {
            facts.append(Fact(name: "Reading", value: "Reads right to left"))
        }
        return facts
    }

    private func facts(_ comic: LibraryComic) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(facts(for: comic)) { fact in
                let layout = typeSize.isAccessibilitySize
                    ? AnyLayout(VStackLayout(alignment: .leading, spacing: 2))
                    : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 16))
                Divider().overlay(DSColor.controlEdge.opacity(0.5))
                layout {
                    Text(fact.name)
                        .foregroundStyle(DSColor.muted)
                        .frame(minWidth: 96, alignment: .leading)
                    Text(fact.value)
                        .foregroundStyle(DSColor.ink)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .font(.subheadline)
                .padding(.vertical, 10)
                .accessibilityElement(children: .combine)
            }
        }
    }

    private func unavailable(_ problem: PublishedComicError) -> some View {
        ContentUnavailableView {
            Label(problem == .inactive ? "This comic is no longer available." : "This comic couldn’t load.",
                  systemImage: "book.closed")
        } actions: {
            if problem != .inactive {
                Button {
                    self.problem = nil
                    attempt += 1
                } label: {
                    LibrarySecondaryLabel(title: "Try again", systemImage: nil)
                }
                .buttonStyle(.plain)
            }
        }
        .frame(maxWidth: .infinity)
    }
}
