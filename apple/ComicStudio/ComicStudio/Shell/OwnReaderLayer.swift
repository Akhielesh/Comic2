import SwiftUI

/// The reader with one of the person's own comics (EXPERIENCE § 5.10): full screen, over the tabs or over the Studio. It
/// has no route, so nothing of the comic is written down, handed on to another device or brought back after the app has
/// ended.
struct OwnReaderLayer: Presentable {
    let source: OwnComicSource
    /// The tab it was opened from, for the Studio that may take its place.
    let origin: AppSection

    var style: PresentationStyle { .cover }

    func makeContent() -> some View {
        OwnReaderView(source: source, origin: origin)
            .environment(\.publicationContent, source.content)
    }
}

extension PresentationStack {
    /// Read on a card in My comics or Search. The Studio opens at once where it is known already that its reader has to
    /// show the comic.
    func read(own comic: MyComic, from origin: AppSection, inStudio openStudio: () -> Void) {
        guard let id = UUID(uuidString: comic.id), let person = AccountSession.shared.user?.id,
              !OwnReaderMemory.shared.opensInStudio(id) else { return openStudio() }
        present(OwnReaderLayer(source: OwnComicSource(OwnComic(id: id, person: person)), origin: origin))
    }
}

private struct OwnReaderView: View {
    let source: OwnComicSource
    let origin: AppSection
    @State private var appeared: ContinuousClock.Instant?
    @State private var isLeaving = false
    @Environment(PresentationStack.self) private var presentations

    /// SwiftUI drops what is presented while the reader itself is still coming up.
    private static let arrival = Duration.milliseconds(700)

    var body: some View {
        ReaderScreen(own: source, openStudio: openStudio)
            .onAppear { if appeared == nil { appeared = .now } }
            .onDisappear {
                // Covered by another screen it stays.
                if level == nil { source.close() }
            }
            .onChange(of: AccountSession.shared.user?.id, initial: true) { _, person in
                if person != source.comic.person { leave() }
            }
            .onChange(of: source.ending) { _, ending in
                if ending == .signedOut { leave() }
            }
            .onChange(of: OwnReaderMemory.shared.deleted) { _, deleted in
                if deleted == source.comic.id { leave() }
            }
    }

    private var level: Int? {
        presentations.layers.entries.indices.first { presentations.shows(OwnReaderLayer.self, at: $0) }
    }

    /// Nothing of the comic stays: the pages and the voice go before the screen does.
    private func leave() {
        source.close()
        if let level { presentations.dismiss(from: level) }
    }

    /// The Studio at the comic's Read tab. Opened from there the reader only closes; otherwise the Studio takes its place,
    /// so closing that leads back to where the comic was opened from.
    private func openStudio() {
        guard !isLeaving else { return }
        isLeaving = true
        Task {
            let rest = appeared.map { Self.arrival - $0.duration(to: .now) } ?? Self.arrival
            if rest > .zero { try? await Task.sleep(for: rest) }
            isLeaving = false
            // It may have been closed meanwhile.
            guard let level, !source.isClosed else { return }
            if let studio = presentations.workspaceLevel, studio < level {
                presentations.dismiss(from: level)
            } else {
                let path = StudioPath.comic(source.comic.id, task: .read)
                presentations.route(WorkspaceLayer(origin: origin, destination: .path(path.string)))
            }
        }
    }
}
