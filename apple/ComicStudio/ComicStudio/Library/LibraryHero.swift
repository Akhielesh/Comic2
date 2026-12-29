import SwiftUI

/// The comic the Library opens with: its cover large, its name, Read, and a few words about it.
struct LibraryHero: View {
    let comic: LibraryComic
    let metrics: LibraryMetrics
    /// False while the first-run card has the Library's one filled control.
    var hasFilledControl = true
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(LibraryScreen.self) private var screen
    @Environment(PresentationStack.self) private var presentations
    @Environment(OfflineAsk.self) private var offlineAsk: OfflineAsk?
    @Environment(\.openLibraryComic) private var open
    @Environment(\.startComicLike) private var startComicLike
    @OpenComicWindow private var openInNewWindow

    private var place: String { "hero/" + comic.id }
    private var isAccessibilitySize: Bool { typeSize.isAccessibilitySize }

    /// The words go under the cover when there is no room beside it, and under a landscape cover on a phone, where the
    /// art takes the full width.
    private var isStacked: Bool {
        isAccessibilitySize
            || !metrics.isWide && (typeSize >= .xxxLarge || isLandscape || metrics.contentWidth < 300)
    }

    private var isLandscape: Bool { comic.isOriginal && comic.isLandscape }

    private var coverWidth: CGFloat {
        if isStacked { return isLandscape ? min(520, metrics.contentWidth) : min(220, metrics.contentWidth * 0.66) }
        if metrics.isWide { return metrics.contentWidth * (isLandscape ? 0.5 : 0.28) }
        return metrics.contentWidth * 0.4
    }

    /// On top of its words the cover stands on them; beside them it lines up with them.
    private var coverAlignment: Alignment {
        if isStacked { return .bottomLeading }
        return metrics.isWide ? .leading : .topLeading
    }

    private var actions: LibraryComicActions {
        LibraryComicActions(comic: comic, place: place, screen: screen, open: open, presentations: presentations,
                            offlineAsk: offlineAsk, openWindow: openInNewWindow, startLike: startComicLike)
    }

    private var savedPage: Int? { LibraryStore.shared.reading.unfinishedPage(of: comic) }

    private var readTitle: String {
        guard let savedPage else { return "Read comic" }
        return "Continue from page \(savedPage)"
    }

    private var readName: String {
        guard let savedPage else { return "Read " + comic.title }
        return "Continue \(comic.title) from page \(savedPage)"
    }

    var body: some View {
        let layout = isStacked
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 14))
            : AnyLayout(HStackLayout(alignment: metrics.isWide ? .center : .top, spacing: metrics.isWide ? 32 : 16))
        layout {
            NavigationLink(value: LibraryRoute.comic(comic.id, place: place)) {
                LibraryCoverArt(comic: comic, longEdge: isLandscape ? coverWidth : coverWidth * 1.5,
                                alignment: coverAlignment)
                    .frame(width: coverWidth, height: isLandscape ? coverWidth * 2 / 3 : coverWidth * 1.5)
                    .libraryZoomSource(comic, place: place)
            }
            .buttonStyle(LibraryCoverButtonStyle())
            .hoverEffect(.lift)
            .contextMenu {
                actions.menu
            } preview: {
                LibraryCoverPreview(comic: comic, showsCoverOnly: isAccessibilitySize)
            }
            // About, below, says the same with words, and has the menu's actions.
            .accessibilityHidden(true)
            words
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(comic.isOriginal ? "Featured original" : "Featured comic")
                .font(.caption.weight(.bold))
                .textCase(.uppercase)
                .tracking(1.2)
                .foregroundStyle(DSColor.muted)
            Text(comic.title)
                .font(.system(metrics.isWide ? .largeTitle : .title2, design: .serif, weight: .bold))
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            LibraryFacts(comic: comic)
                .font(.caption.weight(.semibold))
                .foregroundStyle(DSColor.muted)
                .fixedSize(horizontal: false, vertical: true)
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 10) {
                    readButton.fixedSize()
                    aboutButton.fixedSize()
                }
                VStack(alignment: .leading, spacing: 10) {
                    readButton
                    aboutButton
                }
            }
            .padding(.vertical, 8)
            // After the buttons, so Read shows without scrolling on the smallest iPhone.
            if !comic.summary.isEmpty {
                Text(comic.summary)
                    .font(.subheadline)
                    .foregroundStyle(DSColor.ink)
                    .lineLimit(isAccessibilitySize ? nil : (metrics.isWide ? 6 : 2))
                    .libraryReadableWidth()
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var readButton: some View {
        Button { actions.read() } label: {
            LibraryPrimaryLabel(title: readTitle, systemImage: "book", isFilled: hasFilledControl)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(readName)
        .accessibilityHint("Opens the reader.")
        .accessibilityInputLabels(["Read", "Read comic", "Read \(comic.title)"])
        .accessibilityIdentifier("library.featured")
    }

    private var aboutButton: some View {
        NavigationLink(value: LibraryRoute.comic(comic.id, place: place)) {
            LibrarySecondaryLabel(title: "About", systemImage: nil)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("About \(comic.title)")
        .accessibilityHint("Shows the comic’s page.")
        .accessibilityActions { actions.otherWaysToRead }
        .accessibilityAction(named: actions.keepOffline.title) { actions.keepOffline.run() }
        .accessibilityAction(named: "Copy link") { screen.copyLink(to: comic) }
        .accessibilityActions { actions.otherWaysToUse }
        .accessibilityAction(named: ComicSafetyItems.reportTitle) { actions.safety.report() }
        .accessibilityAction(named: ComicSafetyItems.hideTitle) { actions.safety.hide() }
        .accessibilityIdentifier("library.featured.about")
    }
}
