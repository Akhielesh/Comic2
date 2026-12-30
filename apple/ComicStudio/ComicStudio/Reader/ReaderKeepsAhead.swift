import SwiftUI

/// The files ahead of the reader, as `OfflineReading` works through them: which one is next is decided before each, from
/// the page that is on the screen by then.
@MainActor
final class ReaderAheadWork {
    fileprivate struct Place: Equatable {
        var pages: [PublishedBookPage] = []
        var position: ReaderPosition?
        var shown = 0..<0
    }

    fileprivate var place = Place()
    private var rule = ReadingAhead()
    private var files = FilesAhead()
    private var quietUntil = Date.distantPast

    fileprivate var isWorthATurn: Bool { files.isWorthATurn }

    fileprivate func begin(_ rule: ReadingAhead) {
        self.rule = rule
        files = FilesAhead()
        rest()
    }

    /// The page on the screen has the device to itself for a moment.
    fileprivate func rest() { quietUntil = Date().addingTimeInterval(ReadingAhead.pause) }

    /// Nil when there is no other, or the reader ended the work.
    func next() async -> URL? {
        while case let wait = quietUntil.timeIntervalSinceNow, wait > 0 {
            guard (try? await Task.sleep(for: .seconds(wait))) != nil else { return nil }
        }
        let place = place
        return files.next(in: rule.pages(of: place.pages.count, shown: place.shown).flatMap { place.pages[$0].files })
    }

    func ended(_ url: URL, _ outcome: FilesAhead.Outcome) {
        files.ended(url, outcome)
        if FilesAhead.waits(after: outcome) { rest() }
    }
}

extension View {
    /// Pages of the open comic come onto this device before they are shown (`ReadingAhead`): never for a comic that
    /// leaves nothing here (`comic` is nil) or that is hidden here, and never from the background. There the reader also
    /// gives up the pages that are not on the screen (`givesUpPages`), and has them ready again when the app comes back.
    @MainActor
    func keepsAhead(_ pages: [PublishedBookPage], at position: ReaderPosition, showing shown: Range<Int>,
                    images: ReaderPageImages, connection: ReadingConnection, isLowPower: Bool, comic: String?,
                    isGlancing: Bool, isReadingAloud: Bool) -> some View {
        modifier(ReaderKeepsAhead(place: .init(pages: pages, position: position, shown: shown), images: images,
                                  connection: connection, isLowPower: isLowPower, comic: comic, isGlancing: isGlancing,
                                  isReadingAloud: isReadingAloud))
    }
}

@MainActor
private struct ReaderKeepsAhead: ViewModifier {
    let place: ReaderAheadWork.Place
    let images: ReaderPageImages
    let connection: ReadingConnection
    let isLowPower: Bool
    let comic: String?
    let isGlancing: Bool
    /// The voice has begun, and plays or is paused.
    let isReadingAloud: Bool

    @State private var ahead = ReadingAhead()
    @State private var work = ReaderAheadWork()
    /// A reader under another one stays at rest, also when the app comes back. It wakes when it is uncovered.
    @State private var isShown = false
    @Environment(\.publicationContent) private var content
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.presentedLayer) private var layer
    @Environment(PresentationStack.self) private var presentations

    /// A change starts the work again, or ends it.
    private struct Run: Equatable {
        let isAllowed: Bool
        let round: Int
        let goesOn: Bool
        /// Until the comic is being read each page has its own few files. After that a turn changes only their order.
        let position: ReaderPosition?
    }

    private struct Stay: Equatable {
        let isAllowed: Bool
        let round: Int
    }

    private var isAllowed: Bool {
        // Somebody who hides the comic, or blocks its creator, can read on, but nothing more of it is fetched for later.
        ReadingAhead.Standing(connection: connection, isLowPower: isLowPower,
                              isKeepable: comic.map(HiddenComicsStore.shared.isHidden) == false, isGlance: isGlancing,
                              isDownloading: comic.map(OfflineLibrary.shared.isDownloading) == true,
                              isInFront: scenePhase != .background && presentations.layers.isInFront(layer)).isAllowed
    }

    func body(content view: Content) -> some View {
        let isAllowed = isAllowed
        view
            .onChange(of: place, initial: true) { old, new in
                work.place = new
                if old.pages != new.pages {
                    ahead.opened()
                } else if old.position != new.position {
                    ahead.turned()
                    work.rest()
                }
            }
            .task(id: Run(isAllowed: isAllowed, round: ahead.round, goesOn: ahead.goesOn,
                          position: ahead.goesOn ? nil : place.position), priority: .utility) {
                guard isAllowed else { return }
                work.begin(ahead)
                await content.keepAhead(work)
                if !Task.isCancelled, work.isWorthATurn { ahead.gaveUp() }
            }
            .task(id: Stay(isAllowed: isAllowed, round: ahead.round)) {
                // One wait, while the comic is open. It ends with the reader.
                guard isAllowed, !ahead.goesOn,
                      (try? await Task.sleep(for: .seconds(ReadingAhead.stay))) != nil else { return }
                ahead.stayed()
            }
            .onAppear { isShown = true }
            .onDisappear { isShown = false }
            // Only a real move to the background: Control Center and a call leave the scene inactive.
            .onChange(of: scenePhase) { old, new in
                if new == .background {
                    let isPlaying = isReadingAloud && PublishedNarrator.current?.isPlaying == true
                    if ReadingAhead.givesUpPages(isPlaying: isPlaying, isKeepable: comic != nil, connection: connection) {
                        images.trim()
                    }
                } else if old == .background, isShown {
                    images.resume()
                }
            }
    }
}
