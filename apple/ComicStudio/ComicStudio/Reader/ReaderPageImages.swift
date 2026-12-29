import Foundation
import ImageIO
import Network
import Observation
import SwiftUI
import UIKit

/// What a page's picture is made of: its art, and the letters the app paints over it, where the art has none. Two pages
/// can share their art, and one page has other letters in another language.
struct ReaderPicture: Hashable, Sendable {
    let art: URL
    var letters: LetterSource?
    /// Smaller copies of the art, where the publication has them. They are the same page, so they do not count when two
    /// pictures are compared: whatever a page was made from is found under its own file.
    var small: URL?
    var medium: URL?

    static func == (one: Self, other: Self) -> Bool { one.art == other.art && one.letters == other.letters }

    func hash(into hasher: inout Hasher) {
        hasher.combine(art)
        hasher.combine(letters)
    }

    /// The file it has where `wanted` is asked for.
    func nearest(to wanted: PageFile) -> PageFile {
        switch wanted {
        case .small where small != nil: return .small
        case .medium where medium != nil: return .medium
        default: return .full
        }
    }

    func url(of file: PageFile) -> URL {
        switch file {
        case .small: return small ?? art
        case .medium: return medium ?? art
        case .full: return art
        }
    }
}

extension PublishedBookPage {
    /// The page's picture; nil when it shows none.
    var picture: ReaderPicture? {
        guard !isWithheld, let imageURL else { return nil }
        return ReaderPicture(art: imageURL, letters: needsWebRenderer ? nil : letters, small: smallImageURL,
                             medium: mediumImageURL)
    }
}

/// One page's picture as far as the reader has it.
@MainActor
@Observable
final class ReaderPageImage {
    /// The page at the size the screen shows it, while it is in the reading window.
    fileprivate(set) var picture: UIImage?
    /// A small copy, kept once a page has been loaded, on a long comic for the pages used last: the page while its
    /// picture is on its way or decoded again, and the thumbnail in the scrubber and the page chooser.
    fileprivate(set) var standIn: UIImage?
    fileprivate(set) var problem: PageLoadProblem?
    /// Its letters could not be drawn. The picture is the art alone, which is not the page: the reader shows the way to
    /// its original layout with it.
    fileprivate(set) var lacksLetters = false
    /// Where the picture with letters was drawn for.
    @ObservationIgnored fileprivate var place: LetterPlace?
    /// The small copy is the page as it was lettered before, until its own is there.
    @ObservationIgnored fileprivate var borrowsStandIn = false
    /// The small copy has more pixels than a thumbnail needs, so it is not kept once the page is far away.
    @ObservationIgnored fileprivate var hasLargeStandIn = false
    /// The file the picture was made from.
    @ObservationIgnored fileprivate var file = PageFile.full
    /// Nothing better than the small copy is on its way: its neighbour is being read in Low Data Mode, or its own file did
    /// not come.
    @ObservationIgnored fileprivate var restsOnStandIn = false
    /// Why its own file did not come, until it is known whether there is a small copy to show instead.
    @ObservationIgnored fileprivate var trouble: PageLoadProblem?
    /// How often it was asked for again by itself since it came on screen.
    @ObservationIgnored fileprivate var tries = 0

    /// Nothing is left to wait for: the page is decoded, or it cannot be.
    var isSettled: Bool { picture != nil || problem != nil || restsOnStandIn }
    fileprivate var hasOwnStandIn: Bool { standIn != nil && !borrowsStandIn }
}

/// The open book's artwork: pages in the reading window decoded off the main thread and held, everything else let go
/// (§ 5.4). While a page's file is on its way its small copy stands in, which is there after a tenth of the bytes. A page
/// that failed keeps its own problem and its own retry; the others carry on.
@MainActor
@Observable
final class ReaderPageImages {
    /// A page's width over its height, from the first page decoded; spreads are laid out with it.
    private(set) var pageAspect: Double?

    @ObservationIgnored private var pages: [ReaderPicture: ReaderPageImage] = [:]
    @ObservationIgnored private var tasks: [ReaderPicture: (id: UUID, task: Task<Void, Never>)] = [:]
    /// The small copies on their way to stand in for a page in the window.
    @ObservationIgnored private var looks: [ReaderPicture: (id: UUID, task: Task<Void, Never>)] = [:]
    /// The pages on screen that show less than they should, until they are asked for again.
    @ObservationIgnored private var waits: [ReaderPicture: Task<Void, Never>] = [:]
    @ObservationIgnored private var window: [ReaderPicture] = []
    @ObservationIgnored private var visible: Set<ReaderPicture> = []
    /// The pages on screen before these. A turn may still be taking them away.
    @ObservationIgnored private var leaving: Set<ReaderPicture> = []
    @ObservationIgnored private var standIns = RecentPages<ReaderPicture>()
    @ObservationIgnored private var mayFetch: Set<ReaderPicture> = []
    @ObservationIgnored private var visibleFile = PageFile.full
    @ObservationIgnored private var neighbourFile = PageFile.full
    /// Downloaded files of recent pages, so turning back never needs the network again. The system empties it under
    /// memory pressure.
    @ObservationIgnored private let files: NSCache<NSURL, NSData> = {
        let cache = NSCache<NSURL, NSData>()
        cache.totalCostLimit = 48 * 1024 * 1024
        return cache
    }()
    @ObservationIgnored private var source: PublicationContentSource?
    @ObservationIgnored private var pixels = 2_048
    /// The longest side of a small copy that stands in for a page: all the pixels of a file that is 480 wide.
    private static let standInPixels = 720
    /// The room a page has now, for the ones whose letters are drawn here.
    @ObservationIgnored private var place = LetterPlace(width: 0, height: 0, scale: 2)
    @ObservationIgnored private var hasDrawnLetters = false

    /// The page with this picture. Reading it starts nothing.
    func page(_ picture: ReaderPicture) -> ReaderPageImage {
        let known = pages[picture]
        let page = known ?? ReaderPageImage()
        if known == nil { pages[picture] = page }
        // In another language, or after its author changed it, the page keeps its old letters until it has the new ones,
        // so it never goes blank.
        if page.picture == nil, page.standIn == nil, let letters = picture.letters {
            let before = pages.filter { $0.key.art == picture.art && $0.key.letters?.page == letters.page && !$0.value.lacksLetters }
            // Views read the small copy: it is written only when there is one to borrow.
            if let old = before.values.compactMap(\.picture).first ?? before.values.compactMap(\.standIn).first {
                page.standIn = old
                page.borrowsStandIn = true
            }
        }
        return page
    }

    /// Whether the page shows its original layout's button: only the web can put it together, or its letters could not be
    /// drawn here.
    func needsOriginal(_ page: PublishedBookPage) -> Bool {
        page.needsWebRenderer || page.picture.map { self.page($0).lacksLetters } == true
    }

    /// Holds `pictures` ready, nearest need first, and lets every other one go. `visible` are the ones on screen, which
    /// `place` tells about. A page not in `mayFetch` is prepared only when its file is already here.
    func keep(_ pictures: [ReaderPicture], visible: Set<ReaderPicture>, mayFetch: Set<ReaderPicture>,
              visibleFile: PageFile, neighbourFile: PageFile, longestSide: CGFloat, place: LetterPlace,
              from source: PublicationContentSource) {
        self.source = source
        self.place = place
        self.visibleFile = visibleFile
        self.neighbourFile = neighbourFile
        pixels = min(2_600, max(1_600, Int(longestSide.rounded(.up))))
        window = pictures
        // A page that failed while it was only being prepared gets a fresh start when the reader reaches it.
        let arrived = visible.subtracting(self.visible)
        for picture in arrived {
            let page = page(picture)
            page.problem = nil
            page.tries = 0
        }
        if visible != self.visible { leaving = self.visible }
        self.visible = visible
        self.mayFetch = mayFetch
        for picture in Set(tasks.keys).union(looks.keys) where !pictures.contains(picture) { stop(picture) }
        for (picture, wait) in waits where !visible.contains(picture) {
            wait.cancel()
            waits[picture] = nil
        }
        for (picture, page) in pages where !pictures.contains(picture) {
            page.picture = nil
            page.restsOnStandIn = false
            // It is tried again when it comes near.
            page.problem = nil
            page.trouble = nil
            if page.lacksLetters || page.borrowsStandIn || page.hasLargeStandIn, !leaving.contains(picture) {
                page.standIn = nil
                page.lacksLetters = false
            }
        }
        resume()
        // Its letters may have taken too long while it waited behind another page, and be there by now.
        for picture in arrived where page(picture).lacksLetters { start(picture, again: true) }
    }

    /// The pages in the window that are missing are prepared, as far as they may be fetched.
    func resume() {
        for picture in window where mayFetch.contains(picture) || isInHand(picture) { start(picture) }
    }

    private func isInHand(_ picture: ReaderPicture) -> Bool {
        [.full, wanted(picture)].contains { files.object(forKey: picture.url(of: $0) as NSURL) != nil }
    }

    /// The reader has left the screen: nothing more is fetched or drawn for it.
    func pause() {
        for picture in Set(tasks.keys).union(looks.keys) { stop(picture) }
        for wait in waits.values { wait.cancel() }
        waits = [:]
    }

    private func stop(_ picture: ReaderPicture) {
        tasks.removeValue(forKey: picture)?.task.cancel()
        looks.removeValue(forKey: picture)?.task.cancel()
    }

    /// Try again on one page.
    func retry(_ picture: ReaderPicture) {
        let page = page(picture)
        page.problem = nil
        page.tries = 0
        start(picture)
    }

    /// The connection is back: every page in the window that is missing loads by itself.
    func retryMissing() {
        for picture in window { retry(picture) }
    }

    /// Loads a page's small copy for the scrubber or the page chooser, without holding the full picture and without a
    /// download of it, unless the page has no smaller file or that one did not come. That download is kept like any
    /// other, because the page is read from it later.
    func loadStandIn(_ picture: ReaderPicture, from source: PublicationContentSource) async {
        if page(picture).hasOwnStandIn { return standIns.use(picture) }
        // It comes with the page itself.
        guard tasks[picture] == nil, looks[picture] == nil else { return }
        do {
            let file: Data
            if let own = await ownFile(of: picture, from: source) {
                file = own
            } else {
                file = try await copy(.small, of: picture, from: source).data
            }
            let made = try await standIn(of: picture, from: file, pixels: LetteredPicture.smallPixels)
            // The page itself may have come first.
            guard !Task.isCancelled, page(picture).picture == nil else { return }
            let page = page(picture)
            keepStandIn(made.small, for: picture)
            page.lacksLetters = !made.hasLetters
            if let problem = page.problem { settle(picture, after: problem) }
        } catch {
            // The thumbnail keeps its page number; the page itself reports a problem when it is opened.
        }
    }

    /// Memory is short: keep only the pages on screen, and the small copies used last, which the page chooser may be
    /// showing. The others are decoded again when they come near.
    func trim() {
        for (picture, page) in pages where !visible.contains(picture) {
            page.picture = nil
            page.restsOnStandIn = false
        }
        letGoOfStandIns(downTo: RecentPages<ReaderPicture>.limit / 2)
        Task { await LetterEngine.shared.letGo() }
    }

    private func keepStandIn(_ small: UIImage, for picture: ReaderPicture, isLarge: Bool = false) {
        let page = page(picture)
        page.standIn = small
        page.borrowsStandIn = false
        page.hasLargeStandIn = isLarge
        standIns.use(picture)
        letGoOfStandIns(downTo: RecentPages<ReaderPicture>.limit)
    }

    /// The pages in the window keep theirs, so a turn never starts on an empty page.
    private func letGoOfStandIns(downTo limit: Int) {
        for picture in standIns.letGo(downTo: limit, needed: Set(window)) { pages[picture]?.standIn = nil }
    }

    /// Another book, or none.
    func clear() {
        pause()
        pages = [:]
        window = []
        visible = []
        leaving = []
        standIns = RecentPages()
        mayFetch = []
        files.removeAllObjects()
        pageAspect = nil
    }

    deinit {
        // The reader has closed. Another window that is reading starts the engine again by itself.
        if hasDrawnLetters { Task { await LetterEngine.shared.letGo() } }
    }

    /// The file to show a page from now.
    private func wanted(_ picture: ReaderPicture) -> PageFile {
        picture.nearest(to: visible.contains(picture) ? visibleFile : neighbourFile)
    }

    /// `again` asks once more for the letters of a page that shows its art without them.
    private func start(_ picture: ReaderPicture, again: Bool = false) {
        let page = page(picture)
        let wanted = wanted(picture)
        guard let source, tasks[picture] == nil, page.problem == nil else { return }
        if page.picture != nil {
            guard again || page.file < wanted || isOutgrown(page, picture) else { return }
        } else if wanted == .small {
            guard !page.restsOnStandIn, looks[picture] == nil else { return }
        }
        waits.removeValue(forKey: picture)?.cancel()
        page.trouble = nil
        page.restsOnStandIn = false
        let id = UUID()
        let pixels = pixels
        let place = place.looking(close: place.isClose && visible.contains(picture))
        if picture.letters != nil { hasDrawnLetters = true }
        let task = Task { [weak self] in
            do {
                guard let (file, kind) = try await self?.bestFile(of: picture, wanted: wanted, from: source) else {
                    self?.finishWithStandIn(picture, id: id)
                    return
                }
                if let letters = picture.letters {
                    let made = try await LetteredPicture.make(from: file, letters: letters, place: place)
                    self?.finish(picture, id: id, made: made, place: place, file: kind)
                } else {
                    let whole = try await Self.decode(file, pixels: pixels)
                    let small = try await Self.decode(file, pixels: LetteredPicture.smallPixels)
                    self?.finish(picture, id: id, whole: whole, standIn: small, file: kind)
                }
            } catch {
                self?.fail(picture, id: id, error: error)
            }
        }
        tasks[picture] = (id, task)
    }

    /// What to draw the page from: its own file when that is on the device, whatever was asked for. A page without a
    /// picture takes its medium copy when that is in memory, and its own file follows where that is wanted. While another
    /// one is downloaded the small copy stands in; nil when that is all the page is to have for now.
    private func bestFile(of picture: ReaderPicture, wanted: PageFile,
                          from source: PublicationContentSource) async throws -> (data: Data, kind: PageFile)? {
        if let own = await ownFile(of: picture, from: source) { return (own, .full) }
        try Task.checkCancellation()
        if wanted == .medium || page(picture).picture == nil, let medium = picture.medium,
           let held = files.object(forKey: medium as NSURL) { return (held as Data, .medium) }
        look(at: picture, from: source)
        // The small copy asks first.
        await Task.yield()
        try Task.checkCancellation()
        switch wanted {
        case .small: return nil
        case .medium: return try await copy(.medium, of: picture, from: source)
        case .full: return (try await file(at: picture.art, load: source.loadArtwork), .full)
        }
    }

    private func ownFile(of picture: ReaderPicture, from source: PublicationContentSource) async -> Data? {
        if let held = files.object(forKey: picture.art as NSURL) { return held as Data }
        guard let own = await source.artworkHere(picture.art) else { return nil }
        hold(own, at: picture.art)
        return own
    }

    // MARK: Small copies

    /// The small copy stands in as soon as it is there, and is thrown away when the page came first.
    private func look(at picture: ReaderPicture, from source: PublicationContentSource) {
        let page = page(picture)
        guard let small = picture.small, looks[picture] == nil, page.picture == nil, !page.hasOwnStandIn else { return }
        let id = UUID()
        let task = Task { [weak self] in
            guard let file = try? await self?.file(at: small, load: source.loadGlimpse) else {
                self?.finishLook(picture, id: id, made: nil)
                return
            }
            let made = try? await self?.standIn(of: picture, from: file, pixels: Self.standInPixels)
            self?.finishLook(picture, id: id, made: made)
        }
        looks[picture] = (id, task)
    }

    private func finishLook(_ picture: ReaderPicture, id: UUID, made: (small: UIImage, hasLetters: Bool)?) {
        guard looks[picture]?.id == id else { return }
        looks[picture] = nil
        let page = page(picture)
        // Art without its letters is not the page: then the page is waited for.
        if page.picture == nil, let made, made.hasLetters {
            keepStandIn(made.small, for: picture, isLarge: true)
            page.lacksLetters = false
            noteAspect(of: made.small)
            if tasks[picture] == nil, page.trouble == nil { page.restsOnStandIn = true }
        }
        if let trouble = page.trouble { settle(picture, after: trouble) }
    }

    private func standIn(of picture: ReaderPicture, from file: Data,
                         pixels: Int) async throws -> (small: UIImage, hasLetters: Bool) {
        guard let letters = picture.letters else { return (try await Self.decode(file, pixels: pixels), true) }
        hasDrawnLetters = true
        let made = try await LetteredPicture.make(from: file, letters: letters, place: place, onlySmall: true,
                                                  smallPixels: pixels)
        return (UIImage(cgImage: made.small), made.hasLetters)
    }

    /// The page was to have its small copy only. It may have come on screen meanwhile.
    private func finishWithStandIn(_ picture: ReaderPicture, id: UUID) {
        guard tasks[picture]?.id == id else { return }
        tasks[picture] = nil
        if wanted(picture) == .small {
            let page = page(picture)
            page.restsOnStandIn = page.hasOwnStandIn
        } else {
            start(picture)
        }
    }

    // MARK: The page itself

    /// A page with letters is drawn for its place, and again when that changed: the screen turned, or somebody came
    /// closer. It keeps its picture until then.
    private func isOutgrown(_ page: ReaderPageImage, _ picture: ReaderPicture) -> Bool {
        guard picture.letters != nil, let drawn = page.place, let size = page.picture?.size, size.height > 0 else { return false }
        let isOnScreen = visible.contains(picture)
        return !place.looking(close: place.isClose && isOnScreen)
            .isServed(by: drawn, aspect: Double(size.width / size.height), isOnScreen: isOnScreen)
    }

    private func finish(_ picture: ReaderPicture, id: UUID, made: LetteredPicture, place: LetterPlace, file: PageFile) {
        guard tasks[picture]?.id == id else { return }
        let page = page(picture)
        page.place = place
        if page.picture != nil, !page.lacksLetters, !made.hasLetters {
            // The letters it has are better than none, if they are a little coarse.
            tasks[picture] = nil
            return
        }
        page.lacksLetters = !made.hasLetters
        finish(picture, id: id, whole: UIImage(cgImage: made.picture ?? made.small), standIn: UIImage(cgImage: made.small),
               file: file)
    }

    private func finish(_ picture: ReaderPicture, id: UUID, whole: UIImage, standIn: UIImage, file: PageFile) {
        guard tasks[picture]?.id == id else { return }
        tasks[picture] = nil
        looks.removeValue(forKey: picture)?.task.cancel()
        let page = page(picture)
        keepStandIn(standIn, for: picture)
        page.picture = whole
        page.file = file
        page.problem = nil
        page.tries = 0
        noteAspect(of: whole)
        // The page moved on while it was being drawn, or somebody came closer to it.
        start(picture)
    }

    private func noteAspect(of picture: UIImage) {
        guard pageAspect == nil, picture.size.height > 0 else { return }
        pageAspect = Double(picture.size.width / picture.size.height)
    }

    private func fail(_ picture: ReaderPicture, id: UUID, error: Error) {
        // A task that was replaced or cancelled has nothing to say about the page.
        guard tasks[picture]?.id == id else { return }
        tasks[picture] = nil
        guard !PageLoadProblem.isCancellation(error) else { return }
        let page = page(picture)
        let problem = PageLoadProblem(error)
        if page.picture != nil {
            // A picture that was only to be drawn anew stays as it is.
            page.place = place
            if page.file < wanted(picture) { tryLater(picture) }
        } else if looks[picture] != nil {
            page.trouble = problem
        } else {
            settle(picture, after: problem)
        }
    }

    /// The page's file did not come. The page has failed only when it has no small copy either.
    private func settle(_ picture: ReaderPicture, after problem: PageLoadProblem) {
        let page = page(picture)
        page.trouble = nil
        guard page.hasOwnStandIn else { return page.problem = problem }
        page.problem = nil
        page.restsOnStandIn = true
        // Also without a connection: `retryMissing` comes only when the system has said that there was none.
        tryLater(picture)
    }

    /// A page on screen that is softer than it should be says nothing about it, so it is asked for again by itself, less
    /// and less often. When that is of no use either, the next turn or the next connection does it.
    private func tryLater(_ picture: ReaderPicture) {
        let page = page(picture)
        guard visible.contains(picture), waits[picture] == nil,
              let delay = QuietRetry.delay(beforeRetry: page.tries, retryAfter: nil) else { return }
        page.tries += 1
        waits[picture] = Task { [weak self] in
            try? await Task.sleep(for: .seconds(delay))
            guard !Task.isCancelled else { return }
            self?.waits[picture] = nil
            self?.start(picture)
        }
    }

    /// A smaller copy of a page. When there is none, or it does not come, the page's own file is asked for, once.
    private func copy(_ kind: PageFile, of picture: ReaderPicture,
                      from source: PublicationContentSource) async throws -> (data: Data, kind: PageFile) {
        if picture.nearest(to: kind) == kind {
            do {
                return (try await file(at: picture.url(of: kind), load: source.loadGlimpse), kind)
            } catch {
                try Task.checkCancellation()
                guard !PageLoadProblem.isCancellation(error), PageLoadProblem(error) != .offline else { throw error }
            }
        }
        return (try await file(at: picture.art, load: source.loadArtwork), .full)
    }

    private func file(at url: URL, load: @Sendable (URL) async throws -> Data) async throws -> Data {
        if let held = files.object(forKey: url as NSURL) { return held as Data }
        let data: Data
        do {
            data = try await load(url)
        } catch {
            try Task.checkCancellation()
            // Without any connection a second try at once is no use.
            guard !PageLoadProblem.isCancellation(error), PageLoadProblem(error) != .offline else { throw error }
            // One quiet second try: a dropped connection is common and says nothing about the page.
            try await Task.sleep(for: .milliseconds(700))
            data = try await load(url)
        }
        hold(data, at: url)
        return data
    }

    private func hold(_ data: Data, at url: URL) {
        files.setObject(data as NSData, forKey: url as NSURL, cost: data.count)
    }

    /// ImageIO makes the copy at the size asked for, already decoded, so drawing it costs the main thread nothing.
    nonisolated private static func decode(_ data: Data, pixels: Int) async throws -> UIImage {
        try await Task.detached(priority: .userInitiated) {
            guard let source = CGImageSourceCreateWithData(data as CFData, nil),
                  let picture = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                    kCGImageSourceCreateThumbnailFromImageAlways: true,
                    kCGImageSourceCreateThumbnailWithTransform: true,
                    kCGImageSourceShouldCacheImmediately: true,
                    kCGImageSourceThumbnailMaxPixelSize: pixels
                  ] as CFDictionary) else { throw URLError(.cannotDecodeContentData) }
            return UIImage(cgImage: picture)
        }.value
    }
}

/// The connection, for how far ahead to fetch and for trying missing pages again when it returns.
@MainActor
@Observable
final class ReaderConnection {
    private(set) var kind = ReadingConnection.unmetered

    @ObservationIgnored private var monitor: NWPathMonitor?

    /// Starts watching, once. The reader calls it when it appears.
    func start() {
        guard monitor == nil else { return }
        #if DEBUG && targetEnvironment(simulator)
        if ProcessInfo.processInfo.environment["COMIC_UI_TEST_NETWORK"] == "none" {
            kind = .offline
            return
        }
        #endif
        let monitor = NWPathMonitor()
        self.monitor = monitor
        monitor.pathUpdateHandler = { [weak self] path in
            let kind = Self.kind(of: path)
            Task { @MainActor [weak self] in
                if self?.kind != kind { self?.kind = kind }
            }
        }
        monitor.start(queue: DispatchQueue(label: "ai.dreamstreamstudio.comicstudio.reader.connection"))
    }

    deinit {
        monitor?.cancel()
    }

    nonisolated private static func kind(of path: NWPath) -> ReadingConnection {
        guard path.status == .satisfied else { return .offline }
        if path.isConstrained { return .lowData }
        return path.isExpensive ? .cellular : .unmetered
    }
}
