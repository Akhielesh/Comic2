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
            .tellsOfRuns()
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

extension PresentationStack {
    /// The page gives an answer ten seconds and then opens its own reader, so this has to be over before.
    private static let patience = 7.0

    /// The Studio asked for one of the person's comics in this reader (bridge `reader.open`, docs/ios/README.md § 3.4).
    /// It is read before anything shows, once, so the Studio's own reader opens in its place when it cannot be shown.
    func read(_ request: StudioReaderRequest, for person: String) async -> StudioBridgeAnswer {
        guard let studio = studioInFront else { return .cancelled }
        let isTableRead = request.mode == .tableRead
        let comic = OwnComic(id: request.comicID, person: person, page: request.page ?? (isTableRead ? 0 : nil),
                             language: request.language)
        let source = OwnComicSource(comic)
        let opening = Task { await source.open(.once, audio: isTableRead ? request.language : nil) }
        let outcome = await FirstAnswer<OwnComicOutcome?>.value(of: opening, within: Self.patience) ?? .failed
        // Meanwhile the Studio may have closed, or been opened again with another comic, something may have come up over it,
        // or somebody else signed in.
        if outcome.step(at: .studio) == .show, request.hasEdition(in: source.book?.languages ?? []),
           studioInFront == studio, AccountSession.shared.user?.id == person,
           present(OwnReaderLayer(source: source, origin: .myComics)) {
            if isTableRead { ReadToMeRequest.shared.ask(for: ReaderComic.readAloudID(of: comic.id.uuidString), in: self) }
            return .success
        }
        source.close()
        return outcome.step(at: .studio) == .declineForGood ? .unavailable : .cancelled
    }

    /// The Studio on screen, with nothing over it and while the reader can come up there.
    private var studioInFront: UUID? {
        guard let level = workspaceLevel, let front = layers.front, layers.entry(at: level)?.id == front else { return nil }
        return front
    }
}

private struct OwnReaderView: View {
    let source: OwnComicSource
    let origin: AppSection
    @State private var appeared: ContinuousClock.Instant?
    @State private var isLeaving = false
    /// The Studio lies under the reader, as it does for as long as the reader is there. Kept, so that the End card says
    /// the same while it goes.
    @State private var isOverStudio = false
    /// When the Studio was last opened or closed over this reader. What My comics knew before may be done since.
    @State private var studioMoved: Date?
    @Environment(PresentationStack.self) private var presentations
    @Environment(\.presentedLayer) private var layer

    /// SwiftUI drops what is presented while the reader itself is still coming up.
    private static let arrival = Duration.milliseconds(700)

    var body: some View {
        ReaderScreen(own: source) { openStudio(at: .comic(source.comic.id, task: .read)) }
            .environment(\.ownComicOnward, OwnComicOnward(way: wayOn) { openStudio(at: $0) })
            .onChange(of: hasStudioAbove) { studioMoved = Date() }
            .onAppear {
                guard appeared == nil else { return }
                appeared = .now
                isOverStudio = hasStudioBelow
            }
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

    /// This reader's own place: from the notice over it the Studio can open, and one more of the person's comics over that.
    private var level: Int? {
        presentations.layers.entries.firstIndex { $0.id == layer }
    }

    private var hasStudioBelow: Bool {
        guard let level, let studio = presentations.workspaceLevel else { return false }
        return studio < level
    }

    /// The run notice opens it over the reader.
    private var hasStudioAbove: Bool {
        level.map { presentations.shows(WorkspaceLayer.self, above: $0) } ?? false
    }

    /// What the End card offers. It asks for no list: My comics reads it when it is due.
    private var wayOn: OwnComicWayOn {
        let list = MyComicsStore.shared
        let wasReadSince = studioMoved.map { (list.lastRead ?? .distantPast) > $0 } ?? true
        return OwnComicWayOn(after: source.comic.id, in: list.comics, isCurrent: list.isCurrent && wasReadSince,
                             isOffline: NetworkStatus.shared.isOffline, isOverStudio: isOverStudio)
    }

    /// Nothing of the comic stays: the pages and the voice go before the screen does.
    private func leave() {
        source.close()
        if let level { presentations.dismiss(from: level) }
    }

    /// The Studio at a place of the comic. Opened from there the reader only closes; otherwise the Studio takes its place,
    /// so closing that leads back to where the comic was opened from.
    private func openStudio(at path: StudioPath?) {
        guard !isLeaving else { return }
        isLeaving = true
        Task {
            let rest = appeared.map { Self.arrival - $0.duration(to: .now) } ?? Self.arrival
            if rest > .zero { try? await Task.sleep(for: rest) }
            isLeaving = false
            // It may have been closed meanwhile.
            guard let level, !source.isClosed else { return }
            if hasStudioBelow {
                presentations.dismiss(from: level)
            } else {
                let path = path ?? .comic(source.comic.id)
                presentations.route(WorkspaceLayer(origin: origin, destination: .path(path.string)))
            }
        }
    }
}
