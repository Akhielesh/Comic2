import Accessibility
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
    private(set) var notice: String?
    /// The comic hidden last, while Undo is offered for it.
    var justHidden: HiddenComics.Entry?
    @ObservationIgnored private var noticeEnd: Task<Void, Never>?

    /// Opens the reader at the person's saved page, or at the cover when they start over.
    func read(_ comic: LibraryComic, from place: String?, startingOver: Bool = false, open: OpenLibraryComic) {
        zoomPlace = place
        LibraryStore.shared.opened(comic)
        open(startingOver ? comic.link.appending(queryItems: [URLQueryItem(name: "p", value: "0")]) : comic.link)
    }

    func copyLink(to comic: LibraryComic) {
        UIPasteboard.general.url = comic.link
        show("Link copied")
    }

    func hide(_ comic: LibraryComic) {
        let entry = HiddenComics.Entry(id: comic.id, title: comic.title)
        withAnimation(UIAccessibility.isReduceMotionEnabled ? nil : .default) {
            HiddenComicsStore.shared.hide(entry)
            justHidden = entry
        }
        HiddenComicNotice.announce(entry)
    }

    private func show(_ text: String) {
        notice = text
        AccessibilityNotification.Announcement(text).post()
        noticeEnd?.cancel()
        noticeEnd = Task {
            try? await Task.sleep(for: .seconds(2))
            if !Task.isCancelled { notice = nil }
        }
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
    /// reader, and the short note. `filter` is the one the root shows, so a comic's page offers no more than it.
    func libraryScreens(_ screen: LibraryScreen, filter: LibraryFilter = .all,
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
            .environment(\.openLibraryComic, open)
            .keepsOffline()
            .overlay(alignment: .bottom) {
                VStack(spacing: 8) {
                    if let notice = screen.notice {
                        Text(notice)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(DSColor.onInk)
                            .padding(.horizontal, 16)
                            .padding(.vertical, 10)
                            .background(DSColor.ink, in: Capsule())
                            .allowsHitTesting(false)
                            .accessibilityHidden(true)
                            .transition(.opacity)
                    }
                    if let comic = screen.justHidden, HiddenComicsStore.shared.isHidden(comic.id) {
                        HiddenComicNotice(comic: comic) { screen.justHidden = nil }
                            .transition(.opacity)
                    }
                }
                .padding(16)
            }
            .animation(.easeOut(duration: 0.2), value: screen.notice)
            .animation(.easeOut(duration: 0.2), value: screen.justHidden)
    }
}

private struct LibraryDestination: View {
    let route: LibraryRoute
    let filter: LibraryFilter

    var body: some View {
        switch route {
        case .comic(let id, _):
            LibraryComicPage(id: id, filter: filter)
        case .shelf(let kind, let filter):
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
    /// Opens the comic in a window of its own; nil where there is only one.
    let openWindow: (@MainActor (LibraryComic) -> Void)?
    /// Starts a comic with an Original's look (`\.startComicLike`).
    let startLike: ((String) -> Void)?

    private var savedPage: Int? { LibraryStore.shared.reading.unfinishedPage(of: comic) }

    var readTitle: String {
        guard let savedPage else { return "Read" }
        return "Continue from page \(savedPage)"
    }

    var keepOffline: KeepOfflineAction { KeepOfflineAction(slug: comic.id, ask: offlineAsk) }

    var safety: ComicSafety {
        ComicSafety(slug: comic.id, canHide: true,
                    report: {
                        let subject = ReportSubject(slug: comic.id, title: comic.title)
                        _ = presentations.present(ReportLayer(subject: subject))
                    },
                    hide: { screen.hide(comic) })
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

    /// The ways to read that not every comic or device has, among VoiceOver's actions.
    @ViewBuilder var otherWaysToRead: some View {
        if canReadToMe { Button("Read to me") { readToMe() } }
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
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let window = scenes.first { $0.activationState == .foregroundActive }?.keyWindow
        guard let view = window?.rootViewController?.view else { return }
        let request = StudioShareRequest(title: comic.title, url: comic.link, text: nil)
        Task { _ = await StudioShareSheet().open(request, over: view) }
    }

    @ViewBuilder var menu: some View {
        Button { read() } label: { Label(readTitle, systemImage: "book") }
        if canReadToMe {
            Button { readToMe() } label: { Label("Read to me", systemImage: "speaker.wave.2") }
        }
        if savedPage != nil {
            Button { read(startingOver: true) } label: {
                Label("Start from the beginning", systemImage: "arrow.counterclockwise")
            }
        }
        windowItem
        KeepOfflineMenuItem(slug: comic.id, ask: offlineAsk)
        LibraryShareLink(comic: comic)
        Button { screen.copyLink(to: comic) } label: { Label("Copy link", systemImage: "link") }
        startLikeThisItem
        Divider()
        ComicSafetyItems(safety: safety)
    }
}

/// A cover or row that opens its comic: the comic's page, or on Continue reading the reader itself, at the saved
/// page. A long press, a secondary click or VoiceOver's actions offer the rest.
struct LibraryComicLink<Content: View>: View {
    let comic: LibraryComic
    let place: String
    var continuesReading = false
    @ViewBuilder let label: () -> Content
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(LibraryScreen.self) private var screen
    @Environment(PresentationStack.self) private var presentations
    @Environment(OfflineAsk.self) private var offlineAsk: OfflineAsk?
    @Environment(\.openLibraryComic) private var open
    @Environment(\.startComicLike) private var startComicLike
    @OpenComicWindow private var openInNewWindow

    var body: some View {
        link
            .buttonStyle(LibraryCoverButtonStyle())
            .hoverEffect(.lift)
            .accessibilityElement(children: .combine)
            .accessibilityHint(hint)
            .accessibilityIdentifier("library.comic." + comic.id)
            .accessibilityAction(named: actions.readTitle) { actions.read() }
            .accessibilityActions { actions.otherWaysToRead }
            .accessibilityAction(named: actions.keepOffline.title) { actions.keepOffline.run() }
            .accessibilityAction(named: "Copy link") { screen.copyLink(to: comic) }
            .accessibilityActions { actions.otherWaysToUse }
            .accessibilityAction(named: ComicSafetyItems.reportTitle) { actions.safety.report() }
            .accessibilityAction(named: ComicSafetyItems.hideTitle) { actions.safety.hide() }
            .contextMenu {
                actions.menu
            } preview: {
                LibraryCoverPreview(comic: comic, showsCoverOnly: typeSize.isAccessibilitySize)
            }
    }

    @ViewBuilder private var link: some View {
        if continuesReading {
            Button { actions.read() } label: { label() }
        } else {
            NavigationLink(value: LibraryRoute.comic(comic.id, place: place)) { label() }
        }
    }

    private var hint: String { continuesReading ? "Opens the reader." : "Shows the comic’s page." }

    private var actions: LibraryComicActions {
        LibraryComicActions(comic: comic, place: place, screen: screen, open: open, presentations: presentations,
                            offlineAsk: offlineAsk, openWindow: openInNewWindow, startLike: startComicLike)
    }
}

/// Share, always with the comic's public link.
struct LibraryShareLink: View {
    let comic: LibraryComic

    var body: some View {
        // Every Original's cover is in the app.
        if comic.isOriginal {
            ShareLink(item: comic.link, preview: SharePreview(comic.title, image: Image("Cover-" + comic.id)))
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

/// The one filled control on a screen. While something else there is filled, it is outlined at the same size.
struct LibraryPrimaryLabel: View {
    let title: String
    var systemImage: String?
    var isFilled = true
    var fillsWidth = false

    var body: some View {
        HStack(spacing: 8) {
            if let systemImage { Image(systemName: systemImage).accessibilityHidden(true) }
            Text(title).multilineTextAlignment(.leading)
        }
        .font(.headline)
        .foregroundStyle(isFilled ? DSColor.onInk : DSColor.ink)
        .padding(.horizontal, 18)
        .padding(.vertical, 10)
        .frame(maxWidth: fillsWidth ? .infinity : nil, minHeight: 48)
        .background(isFilled ? DSColor.ink : Color.clear, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .strokeBorder(isFilled ? Color.clear : DSColor.controlEdge, lineWidth: 1)
        }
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
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(DSColor.ink)
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .frame(minHeight: 48)
        .overlay {
            RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(DSColor.controlEdge, lineWidth: 1)
        }
        .contentShape([.interaction, .hoverEffect], RoundedRectangle(cornerRadius: 10, style: .continuous))
        .hoverEffect(.highlight)
    }
}
