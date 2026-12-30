import SwiftUI
import UIKit

/// A screen pushed over the Library or Search. It holds ids only, so a tab's saved path stays small.
enum LibraryRoute: Codable, Hashable {
    /// A comic's own page, opened from the cover at `place`.
    case comic(String, place: String)
    /// Everything on one shelf.
    case shelf(LibraryShelf.Kind, LibraryFilter)
}

/// What one tab's Library screens share: which cover the reader zooms out of, and the short notes at the bottom.
@MainActor
@Observable
final class LibraryScreen {
    /// The same comic can be on several shelves, and a zoom needs exactly one source, so only the cover that was used
    /// carries the comic's own id.
    private(set) var zoomPlace: String?
    let notice = ShortNotice()
    /// The comic hidden last, while Undo is offered for it.
    var justHidden: HiddenComics.Entry?
    /// The comic taken off Continue reading last, while Undo is offered for it.
    var justRemoved: LibraryComic?

    /// Opens the reader at the person's saved page, or at the cover when they start over.
    func read(_ comic: LibraryComic, from place: String?, startingOver: Bool = false, open: OpenLibraryComic) {
        zoomPlace = place
        LibraryStore.shared.opened(comic)
        open(startingOver ? comic.link.appending(queryItems: [URLQueryItem(name: "p", value: "0")]) : comic.link)
    }

    /// Opens the reader on one page of a comic the person only looks into.
    func look(into comic: LibraryComic, at page: Int, from place: String, open: OpenLibraryComic) {
        zoomPlace = place
        LibraryStore.shared.looked(at: comic)
        open(ReadingGlance.link(to: comic.link, page: page))
    }

    func copyLink(to comic: LibraryComic) {
        UIPasteboard.general.url = comic.link
        notice.show("Link copied")
    }

    func hide(_ comic: LibraryComic) {
        let entry = HiddenComics.Entry(id: comic.id, title: comic.title)
        withAnimation(UIAccessibility.isReduceMotionEnabled ? nil : .default) {
            HiddenComicsStore.shared.hide(entry)
            justHidden = entry
            justRemoved = nil
        }
        HiddenComicNotice.announce(entry)
    }

    /// Its creator is blocked, and the comic has left with them.
    func blocked(_ comic: LibraryComic) {
        withAnimation(UIAccessibility.isReduceMotionEnabled ? nil : .default) {
            justHidden = HiddenComics.Entry(id: comic.id, title: comic.title)
            justRemoved = nil
        }
        HiddenComicNotice.announceBlocked()
    }

    func removeFromContinueReading(_ comic: LibraryComic) {
        withAnimation(UIAccessibility.isReduceMotionEnabled ? nil : .default) {
            LibraryStore.shared.removeFromContinueReading(comic.id)
            justRemoved = comic
            justHidden = nil
        }
        RemovedFromShelfNotice.announce(comic)
    }
}

/// Opens a published comic's link in the reader.
typealias OpenLibraryComic = @MainActor (URL) -> Void

private struct OpenLibraryComicKey: EnvironmentKey {
    static var defaultValue: OpenLibraryComic { { _ in } }
}

extension EnvironmentValues {
    var openLibraryComic: OpenLibraryComic {
        get { self[OpenLibraryComicKey.self] }
        set { self[OpenLibraryComicKey.self] = newValue }
    }
}

extension View {
    /// Everything a tab's root needs to show the Library's covers: the comics' pages and See all lists it pushes, the
    /// reader, and the short note. `filter` is the one the root shows, so a list or a comic's page offers no more than
    /// it; every root says which.
    func libraryScreens(_ screen: LibraryScreen, filter: LibraryFilter,
                        open: @escaping OpenLibraryComic) -> some View {
        modifier(LibraryScreenSupport(screen: screen, open: open))
            // A pushed screen takes its environment from the stack, not from this root, so it is given its own.
            .navigationDestination(for: LibraryRoute.self) { route in
                LibraryDestination(route: route, filter: filter)
                    .modifier(LibraryScreenSupport(screen: screen, open: open))
                    .modifier(LibraryPageZoom(route: route))
            }
    }

    /// Running text and lists of facts keep a line that is easy to read, however wide the window is.
    func libraryReadableWidth() -> some View {
        modifier(LibraryReadableWidth())
    }

    /// A cover's part in the zooms into the comic's page and into the reader.
    func libraryZoomSource(_ comic: LibraryComic, place: String) -> some View {
        modifier(LibraryZoomSource(comic: comic, place: place))
    }
}

private struct LibraryReadableWidth: ViewModifier {
    @ScaledMetric(relativeTo: .body) private var width = LibraryMetrics.readableWidth

    func body(content: Content) -> some View {
        content.frame(maxWidth: width, alignment: .leading)
    }
}

private struct LibraryScreenSupport: ViewModifier {
    let screen: LibraryScreen
    let open: OpenLibraryComic

    func body(content: Content) -> some View {
        content
            .environment(screen)
            .environment(screen.notice)
            .environment(\.openLibraryComic, open)
            .overlay(alignment: .bottom) {
                VStack(spacing: 8) {
                    if let words = screen.notice.words { NoticeCapsule(words: words) }
                    if let comic = screen.justHidden, HiddenComicsStore.shared.isHidden(comic.id) {
                        HiddenComicNotice(comic: comic) { screen.justHidden = nil }
                            .transition(.opacity)
                    }
                    if let comic = screen.justRemoved {
                        RemovedFromShelfNotice(comic: comic) { screen.justRemoved = nil }
                            .transition(.opacity)
                    }
                    OfflineNoteRoom()
                }
                .padding(16)
            }
            .keepsOffline()
            .blocksCreators()
            .animation(.easeOut(duration: 0.2), value: screen.notice.words)
            .animation(.easeOut(duration: 0.2), value: screen.justHidden)
            .animation(.easeOut(duration: 0.2), value: screen.justRemoved)
    }
}

private struct LibraryDestination: View {
    let route: LibraryRoute
    let filter: LibraryFilter

    var body: some View {
        switch route {
        case .comic(let id, _):
            LibraryComicPage(id: id, filter: filter)
        case .shelf(let kind, _):
            // The filter as it is now: a sign-in or another window can change it while this page is open.
            LibraryShelfPage(kind: kind, filter: filter)
        }
    }
}

/// A comic's page grows out of its cover; a See all list slides in as usual. A pushed route never changes, so neither
/// branch flips while the screen is shown.
private struct LibraryPageZoom: ViewModifier {
    let route: LibraryRoute

    @ViewBuilder
    func body(content: Content) -> some View {
        if case .comic(_, let place) = route {
            content.readerZoomDestination(id: LibraryZoomSource.pageID(place))
        } else {
            content
        }
    }
}

private struct LibraryZoomSource: ViewModifier {
    let comic: LibraryComic
    let place: String
    @Environment(LibraryScreen.self) private var screen

    static func pageID(_ place: String) -> String { "page|" + place }

    func body(content: Content) -> some View {
        content
            .readerZoomSource(id: Self.pageID(place))
            .readerZoomSource(id: screen.zoomPlace == place ? comic.id : "cover|" + place)
    }
}

/// What can be done with a comic from its cover, for the long press, the secondary click and VoiceOver's actions.
@MainActor
struct LibraryComicActions {
    let comic: LibraryComic
    let place: String
    let screen: LibraryScreen
    let open: OpenLibraryComic
    let presentations: PresentationStack
    let offlineAsk: OfflineAsk?
    let blockAsk: BlockAsk?
    /// Opens the comic in a window of its own; nil where there is only one.
    let openWindow: (@MainActor (LibraryComic) -> Void)?
    /// Starts a comic with an Original's look (`\.startComicLike`).
    let startLike: ((String) -> Void)?
    /// The shelf the cover stands on, where that matters.
    var shelf: LibraryShelf.Kind?

    private var savedPage: Int? { LibraryStore.shared.reading.unfinishedPage(of: comic) }

    var readTitle: String {
        ComicPageFacts.readTitle(savedPage: savedPage, isRead: LibraryStore.shared.read.contains(comic.id))
    }

    var keepOffline: KeepOfflineAction { KeepOfflineAction(slug: comic.id, ask: offlineAsk) }

    var safety: ComicSafety {
        ComicSafety(slug: comic.id, canHide: true,
                    report: {
                        let subject = ReportSubject(slug: comic.id, title: comic.title)
                        _ = presentations.present(ReportLayer(subject: subject))
                    },
                    hide: { screen.hide(comic) }, block: block)
    }

    private var block: BlockAction? {
        BlockAction(slug: comic.id, title: comic.title, ask: blockAsk, presentations: presentations,
                    blocked: { screen.blocked(comic) })
    }

    /// Blocking the creator, among VoiceOver's actions.
    @ViewBuilder var blockAction: some View {
        if let block { Button(block.title, action: block.run) }
    }

    func read(startingOver: Bool = false) {
        screen.read(comic, from: place, startingOver: startingOver, open: open)
    }

    /// Only a comic whose page was opened is known to have no words. Asked to read another one that has none, the reader
    /// opens it and stays quiet.
    private var canReadToMe: Bool { LibraryStore.shared.details[comic.id]?.readsAloud != false }

    private func readToMe() {
        read()
        ReadToMeRequest.shared.ask(for: comic.id, in: presentations)
    }

    private static let startOverTitle = "Start over"

    /// The ways to read that not every comic or device has, among VoiceOver's actions.
    @ViewBuilder var otherWaysToRead: some View {
        if canReadToMe { Button("Read to me") { readToMe() } }
        if savedPage != nil { Button(Self.startOverTitle) { read(startingOver: true) } }
        if let openWindow { Button(OpenComicWindow.title) { openWindow(comic) } }
    }

    @ViewBuilder var windowItem: some View {
        if let openWindow {
            Button { openWindow(comic) } label: {
                Label(OpenComicWindow.title, systemImage: OpenComicWindow.symbol)
            }
            .accessibilityIdentifier("comic.openWindow")
        }
    }

    static let removeTitle = "Remove from Continue reading"

    /// Only on that shelf: elsewhere nobody would see what it does.
    private var remove: (() -> Void)? {
        shelf == .continueReading ? { screen.removeFromContinueReading(comic) } : nil
    }

    /// A group of its own in the menu.
    @ViewBuilder private var removeGroup: some View {
        if let remove {
            Button(action: remove) { Label(Self.removeTitle, systemImage: "minus.circle") }
                .accessibilityIdentifier("comic.removeFromContinueReading")
            Divider()
        }
    }

    /// The same among VoiceOver's actions.
    @ViewBuilder var removeAction: some View {
        if let remove { Button(Self.removeTitle, action: remove) }
    }

    static let startLikeThisTitle = "Start a comic like this"

    /// Only a Studio Original lends its look.
    private var startLikeThis: (() -> Void)? {
        guard comic.isOriginal, let startLike else { return nil }
        return { startLike(comic.id) }
    }

    @ViewBuilder var startLikeThisItem: some View {
        if let startLikeThis {
            Button(action: startLikeThis) { Label(Self.startLikeThisTitle, systemImage: "paintbrush") }
                .accessibilityHint("Opens the studio with this art style.")
                .accessibilityIdentifier("comic.startLikeThis")
        }
    }

    /// Share, and what an Original offers besides, among VoiceOver's actions.
    @ViewBuilder var otherWaysToUse: some View {
        Button("Share") { share() }
        if let startLikeThis { Button(Self.startLikeThisTitle, action: startLikeThis) }
    }

    /// The system's share button only answers a tap, so VoiceOver's action opens the sheet itself.
    private func share() {
        guard let view = presentations.window?.rootViewController?.view else { return }
        let request = StudioShareRequest(title: comic.title, url: comic.link, text: nil)
        Task { _ = await StudioShareSheet().open(request, over: view) }
    }

    /// Reading first, then having the comic and handing it on, and last, one step further in, what is about not wanting
    /// to see it. Share… can copy the link, so only VoiceOver's actions have that by itself.
    @ViewBuilder var menu: some View {
        Button { read() } label: { Label(readTitle, systemImage: "book") }
        if canReadToMe {
            Button { readToMe() } label: { Label("Read to me", systemImage: "speaker.wave.2") }
        }
        if savedPage != nil {
            Button { read(startingOver: true) } label: {
                Label(Self.startOverTitle, systemImage: "arrow.counterclockwise")
            }
        }
        windowItem
        Divider()
        KeepOfflineMenuItem(slug: comic.id, ask: offlineAsk)
        LibraryShareLink(comic: comic)
        startLikeThisItem
        Divider()
        removeGroup
        Menu {
            ComicSafetyItems(safety: safety)
        } label: {
            Label("Report or hide", systemImage: "flag")
        }
        .accessibilityIdentifier("comic.reportOrHide")
    }
}

/// A cover or row that opens its comic: the comic's page, or on Continue reading the reader itself, at the saved
/// page. A long press, a secondary click or VoiceOver's actions offer the rest.
struct LibraryComicLink<Content: View>: View {
    let comic: LibraryComic
    let place: String
    var shelf: LibraryShelf.Kind?
    /// What a series goes on with opens at its start.
    var isNext = false
    @ViewBuilder let label: () -> Content
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(LibraryScreen.self) private var screen
    @Environment(PresentationStack.self) private var presentations
    @Environment(OfflineAsk.self) private var offlineAsk: OfflineAsk?
    @Environment(BlockAsk.self) private var blockAsk: BlockAsk?
    @Environment(\.openLibraryComic) private var open
    @Environment(\.startComicLike) private var startComicLike
    @OpenComicWindow private var openInNewWindow

    var body: some View {
        link
            .buttonStyle(LibraryCoverButtonStyle())
            .hoverEffect(.lift)
            .accessibilityElement(children: .combine)
            // Voice Control: "Tap Night Market", without the pages, the rating and the style VoiceOver reads after it.
            .accessibilityInputLabels([comic.title])
            .accessibilityHint(hint)
            .accessibilityIdentifier("library.comic." + comic.id)
            .accessibilityAction(named: actions.readTitle) { actions.read() }
            .accessibilityActions { actions.otherWaysToRead }
            .accessibilityAction(named: actions.keepOffline.title) { actions.keepOffline.run() }
            .accessibilityAction(named: "Copy link") { screen.copyLink(to: comic) }
            .accessibilityActions { actions.otherWaysToUse }
            .accessibilityActions { actions.removeAction }
            .accessibilityAction(named: ComicSafetyItems.reportTitle) { actions.safety.report() }
            .accessibilityAction(named: ComicSafetyItems.hideTitle) { actions.safety.hide() }
            .accessibilityActions { actions.blockAction }
            .contextMenu {
                actions.menu
            } preview: {
                LibraryCoverPreview(comic: comic, showsCoverOnly: typeSize.isAccessibilitySize)
            }
    }

    @ViewBuilder private var link: some View {
        if opensReader {
            Button { actions.read() } label: { label() }
        } else {
            NavigationLink(value: LibraryRoute.comic(comic.id, place: place)) { label() }
        }
    }

    private var opensReader: Bool { shelf?.opensReader == true }

    private var hint: String {
        isNext ? "Opens the comic." : opensReader ? "Opens the reader." : "Shows the comic’s page."
    }

    private var actions: LibraryComicActions {
        LibraryComicActions(comic: comic, place: place, screen: screen, open: open, presentations: presentations,
                            offlineAsk: offlineAsk, blockAsk: blockAsk, openWindow: openInNewWindow,
                            startLike: startComicLike, shelf: shelf)
    }
}

/// Share, always with the comic's public link.
struct LibraryShareLink: View {
    let comic: LibraryComic

    var body: some View {
        // Every Original's cover is in the app.
        if comic.isOriginal {
            ShareLink(item: comic.link, preview: SharePreview(comic.title, image: Image("Cover-" + comic.id)))
        } else if let cover = CoverImageLoader.shared.inMemory(comic) {
            ShareLink(item: comic.link, preview: SharePreview(comic.title, image: Image(uiImage: cover)))
        } else {
            ShareLink(item: comic.link, preview: SharePreview(comic.title))
        }
    }
}

/// Covers answer a touch by settling back a little; with Reduce Motion they only dim.
struct LibraryCoverButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        Pressed(configuration: configuration)
    }

    private struct Pressed: View {
        let configuration: ButtonStyleConfiguration
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        var body: some View {
            configuration.label
                .contentShape(Rectangle())
                .opacity(configuration.isPressed ? 0.8 : 1)
                .scaleEffect(configuration.isPressed && !reduceMotion ? 0.97 : 1)
                .animation(reduceMotion ? nil : .easeOut(duration: 0.15), value: configuration.isPressed)
        }
    }
}

/// The one filled control on a screen.
struct LibraryPrimaryLabel: View {
    let title: String
    var systemImage: String?
    var fillsWidth = false

    var body: some View {
        HStack(spacing: 8) {
            if let systemImage { Image(systemName: systemImage).accessibilityHidden(true) }
            Text(title).multilineTextAlignment(.leading)
        }
        .font(.headline)
        .foregroundStyle(DSColor.onInk)
        .padding(.horizontal, 18)
        .padding(.vertical, 10)
        .frame(maxWidth: fillsWidth ? .infinity : nil, minHeight: 48)
        .background(DSColor.ink, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        .contentShape([.interaction, .hoverEffect], RoundedRectangle(cornerRadius: 10, style: .continuous))
        .hoverEffect(.highlight)
    }
}

/// An outlined control beside or under it.
struct LibrarySecondaryLabel: View {
    let title: String
    let systemImage: String?

    var body: some View {
        HStack(spacing: 8) {
            if let systemImage { Image(systemName: systemImage).accessibilityHidden(true) }
            Text(title).multilineTextAlignment(.leading)
        }
        .dsOutlined()
    }
}
