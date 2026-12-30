import Accessibility
import SwiftUI
import UIKit

/// What can be done with an issue from its series' page, for the long press, the secondary click and VoiceOver's actions:
/// what its cover in the Library offers, in the same order and words.
@MainActor
struct SetIssueActions {
    let comic: LibraryComic
    /// The series opens from its link alone. Its issues are read and shared, and nothing of them stays on the device.
    let leavesNoTrace: Bool
    let presentations: PresentationStack
    let offlineAsk: OfflineAsk?
    let blockAsk: BlockAsk
    let read: () -> Void
    let copied: () -> Void
    let hide: () -> Void
    let blocked: () -> Void

    var readTitle: String {
        guard !leavesNoTrace else { return ComicPageFacts.readTitle(savedPage: nil, isRead: false) }
        return ComicPageFacts.readTitle(savedPage: LibraryStore.shared.reading.unfinishedPage(of: comic),
                                        isRead: LibraryStore.shared.read.contains(comic.id))
    }

    /// Only a comic whose page was opened is known to have no words.
    private var canReadToMe: Bool { LibraryStore.shared.details[comic.id]?.readsAloud != false }

    private func readToMe() {
        read()
        ReadToMeRequest.shared.ask(for: comic.id, in: presentations)
    }

    private func copyLink() {
        UIPasteboard.general.url = comic.link
        copied()
    }

    private var safety: ComicSafety {
        ComicSafety(slug: comic.id, canHide: true,
                    report: {
                        let subject = ReportSubject(slug: comic.id, title: comic.title)
                        _ = presentations.present(ReportLayer(subject: subject))
                    },
                    hide: hide,
                    block: BlockAction(slug: comic.id, title: comic.title, ask: blockAsk, presentations: presentations,
                                       blocked: blocked))
    }

    @ViewBuilder var menu: some View {
        Button(action: read) { Label(readTitle, systemImage: "book") }
            .accessibilityIdentifier("set.issue.read")
        if leavesNoTrace {
            LibraryShareLink(comic: comic)
        } else {
            if canReadToMe {
                Button { readToMe() } label: { Label("Read to me", systemImage: "speaker.wave.2") }
            }
            KeepOfflineMenuItem(slug: comic.id, ask: offlineAsk)
            LibraryShareLink(comic: comic)
            Button { copyLink() } label: { Label("Copy link", systemImage: "link") }
            Divider()
            ComicSafetyItems(safety: safety)
        }
    }

    /// The same among VoiceOver's actions.
    @ViewBuilder var spoken: some View {
        Button(readTitle, action: read)
        if leavesNoTrace {
            Button("Share") { share() }
        } else {
            let offline = KeepOfflineAction(slug: comic.id, ask: offlineAsk)
            let safety = safety
            if canReadToMe { Button("Read to me") { readToMe() } }
            Button(offline.title, action: offline.run)
            Button("Share") { share() }
            Button("Copy link") { copyLink() }
            Button(ComicSafetyItems.reportTitle, action: safety.report)
            Button(ComicSafetyItems.hideTitle, action: safety.hide)
            if let block = safety.block { Button(block.title, action: block.run) }
        }
    }

    /// The system's share button only answers a tap, so VoiceOver's action opens the sheet itself.
    private func share() {
        guard let view = presentations.window?.rootViewController?.view else { return }
        let request = StudioShareRequest(title: comic.title, url: comic.link, text: nil)
        Task { _ = await StudioShareSheet().open(request, over: view) }
    }
}

/// In the page's More: all of its issues that are not here yet, with one question. While they come it stops them.
struct SetKeepAllItem: View {
    let page: PublishedSet
    /// The ones the page lists.
    let issues: [SetIssue]
    let now: Date
    let ask: OfflineAsk?
    private var library: OfflineLibrary { .shared }

    var body: some View {
        if library.isKeepingAll(of: page.slug) {
            Button { Task { await library.stopKeeping(allOf: page.slug) } } label: {
                Label(OfflineSeveral.stopTitle, systemImage: "stop.circle")
            }
            .accessibilityHint("What has come stays.")
            .accessibilityIdentifier("set.keepAll.stop")
        } else if ask?.checkingAll == page.slug {
            Button {} label: { Label(OfflineSeveral.checkingTitle, systemImage: "arrow.down.circle") }
                .disabled(true)
                .accessibilityIdentifier("set.keepAll")
        } else {
            keep
        }
    }

    private static func several(of page: PublishedSet, _ issues: [SetIssue], now: Date) -> OfflineSeveral {
        OfflineSeveral(id: page.slug, isCollection: page.isCollection,
                       issues: issues.filter { !HiddenComicsStore.shared.isHidden($0.slug) },
                       filter: LibraryFilterStore.shared.filter, now: now, state: OfflineLibrary.shared.state)
    }

    @ViewBuilder private var keep: some View {
        let isOffline = library.connection == .none
        if !Self.several(of: page, issues, now: now).comics.isEmpty {
            Button {
                ask?.keepAll { [page, issues] in Self.several(of: page, issues, now: ReleaseClock.now) }
            } label: {
                Text(OfflineSeveral.keepTitle(isCollection: page.isCollection))
                if isOffline { Text(OfflineSeveral.needsConnection) }
                Image(systemName: "arrow.down.circle")
            }
            .disabled(isOffline)
            .accessibilityHint("Shows the size and asks first.")
            .accessibilityIdentifier("set.keepAll")
        }
    }
}

/// Says each issue that has come once, wherever on the page VoiceOver is: its row may not even be on the screen.
struct SetIssuesHeard: ViewModifier {
    let rows: [SeriesPlan.Row]
    @Environment(PresentationStack.self) private var presentations
    @Environment(\.presentedLayer) private var layer

    private var states: [String: OfflineState] {
        Dictionary(rows.map { ($0.id, OfflineLibrary.shared.state(of: $0.id)) }, uniquingKeysWith: { first, _ in first })
    }

    func body(content: Content) -> some View {
        content.onChange(of: states) { old, new in
            guard presentations.layers.isInFront(layer) else { return }
            for row in rows where new[row.id] == .kept {
                guard case .downloading? = old[row.id] else { continue }
                // The note about all of them speaks for the last one.
                if OfflineLibrary.shared.endedBatch?.comics.contains(row.id) == true { continue }
                AccessibilityNotification.Announcement("\(row.label) kept offline").post()
            }
        }
    }
}
