import SwiftUI

/// The comic the Library opens with: its cover large, its name, Read, and how its story begins.
struct LibraryHero: View {
    let comic: LibraryComic
    let metrics: LibraryMetrics
    /// False while the first-run card has the Library's one filled control.
    var hasFilledControl = true
    /// A window as short as an iPhone SE's.
    var isShort = false
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(LibraryScreen.self) private var screen
    @Environment(PresentationStack.self) private var presentations
    @Environment(OfflineAsk.self) private var offlineAsk: OfflineAsk?
    @Environment(BlockAsk.self) private var blockAsk: BlockAsk?
    @Environment(\.openLibraryComic) private var open
    @Environment(\.startComicLike) private var startComicLike
    @OpenComicWindow private var openInNewWindow

    private var place: String { "hero/" + comic.id }
    private var isAccessibilitySize: Bool { typeSize.isAccessibilitySize }

    private var layout: LibraryMetrics.Hero {
        metrics.hero(for: comic, isShort: isShort, isAccessibilitySize: isAccessibilitySize)
    }

    /// Over its words the cover stands on them, beside them it lines up with them, and on its stage it is in the middle.
    private var coverAlignment: Alignment {
        if layout.stageHeight != nil { return .center }
        return layout.isStacked ? .bottomLeading : .leading
    }

    private var actions: LibraryComicActions {
        LibraryComicActions(comic: comic, place: place, screen: screen, open: open, presentations: presentations,
                            offlineAsk: offlineAsk, blockAsk: blockAsk, openWindow: openInNewWindow,
                            startLike: startComicLike)
    }

    private var savedPage: Int? { LibraryStore.shared.reading.unfinishedPage(of: comic) }

    private var isRead: Bool { LibraryStore.shared.read.contains(comic.id) }

    private var readTitle: String { ComicPageFacts.readTitle(savedPage: savedPage, isRead: isRead) }

    private var readName: String {
        guard let savedPage else { return "Read " + comic.title + (isRead ? " again" : "") }
        return "Continue \(comic.title) from page \(savedPage)"
    }

    var body: some View {
        let stack = layout.isStacked
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 14))
            : AnyLayout(HStackLayout(alignment: .center, spacing: 32))
        stack {
            NavigationLink(value: LibraryRoute.comic(comic.id, place: place)) { picture }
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

    @ViewBuilder private var picture: some View {
        let size = layout.cover
        let cover = LibraryCoverArt(comic: comic, longEdge: max(size.width, size.height), alignment: coverAlignment)
            .frame(width: size.width, height: size.height)
            .libraryZoomSource(comic, place: place)
        if let stageHeight = layout.stageHeight {
            cover
                .frame(maxWidth: .infinity, minHeight: stageHeight, maxHeight: stageHeight)
                .background {
                    CoverColourField(comic: comic)
                        .environment(\.coverColourEdge, max(size.width, size.height))
                }
                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        } else {
            cover
        }
    }

    private var eyebrow: String { comic.isOriginal ? "Featured original" : "Featured comic" }

    private var words: some View {
        VStack(alignment: .leading, spacing: 6) {
            // At the accessibility sizes it would take two lines from the comic itself, so there it is only spoken.
            if !isAccessibilitySize {
                Text(eyebrow)
                    .font(.caption.weight(.bold))
                    .textCase(.uppercase)
                    .tracking(1.2)
                    .foregroundStyle(DSColor.muted)
            }
            Text(comic.title)
                .font(.system(metrics.isWide ? .largeTitle : .title2, design: .serif, weight: .bold))
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityLabel(isAccessibilitySize ? eyebrow + ", " + comic.title : comic.title)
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
            if !comic.hook.isEmpty {
                Text(comic.hook)
                    .font(.subheadline)
                    .foregroundStyle(DSColor.ink)
                    .lineLimit(isAccessibilitySize || metrics.isWide ? nil : 3)
                    .libraryReadableWidth()
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var readInputLabels: [String] {
        let read = ["Read", "Read comic", "Read " + comic.title]
        if savedPage != nil { return ["Continue", readTitle] + read }
        return isRead ? [readTitle] + read : read
    }

    private var readButton: some View {
        Button { actions.read() } label: {
            LibraryPrimaryLabel(title: readTitle, systemImage: "book", isFilled: hasFilledControl)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(readName)
        .accessibilityHint("Opens the reader.")
        .accessibilityInputLabels(readInputLabels)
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
        .accessibilityActions { actions.blockAction }
        .accessibilityIdentifier("library.featured.about")
    }
}
