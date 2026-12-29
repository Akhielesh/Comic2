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
}

extension PublishedBookPage {
    /// The page's picture; nil when it shows none.
    var picture: ReaderPicture? {
        guard !isWithheld, let imageURL else { return nil }
        return ReaderPicture(art: imageURL, letters: needsWebRenderer ? nil : letters)
    }
}

/// One page's picture as far as the reader has it.
@MainActor
@Observable
final class ReaderPageImage {
    /// The page at the size the screen shows it, while it is in the reading window.
    fileprivate(set) var picture: UIImage?
    /// A small copy, kept once a page has been loaded, on a long comic for the pages used last: the page while its
    /// picture is decoded again, and the thumbnail in the scrubber and the page chooser.
    fileprivate(set) var standIn: UIImage?
    fileprivate(set) var problem: PageLoadProblem?
    /// Its letters could not be drawn. The picture is the art alone, which is not the page: the reader shows the way to
    /// its original layout with it.
    fileprivate(set) var lacksLetters = false
    /// Where the picture with letters was drawn for.
    @ObservationIgnored fileprivate var place: LetterPlace?
    /// The small copy is the page as it was lettered before, until its own is there.
    @ObservationIgnored fileprivate var borrowsStandIn = false

    /// Nothing is left to wait for: the page is decoded, or it cannot be.
    var isSettled: Bool { picture != nil || problem != nil }
}

/// The open book's artwork: pages in the reading window decoded off the main thread and held, everything else let go
/// (§ 5.4). A page that failed keeps its own problem and its own retry; the others carry on.
@MainActor
@Observable
final class ReaderPageImages {
    /// A page's width over its height, from the first page decoded; spreads are laid out with it.
    private(set) var pageAspect: Double?

    @ObservationIgnored private var pages: [ReaderPicture: ReaderPageImage] = [:]
    @ObservationIgnored private var tasks: [ReaderPicture: (id: UUID, task: Task<Void, Never>)] = [:]
    @ObservationIgnored private var window: [ReaderPicture] = []
    @ObservationIgnored private var visible: Set<ReaderPicture> = []
    /// The pages on screen before these. A turn may still be taking them away.
    @ObservationIgnored private var leaving: Set<ReaderPicture> = []
    @ObservationIgnored private var standIns = RecentPages<ReaderPicture>()
    @ObservationIgnored private var mayFetch: Set<ReaderPicture> = []
    /// Downloaded files of recent pages, so turning back never needs the network again. The system empties it under
    /// memory pressure.
    @ObservationIgnored private let files: NSCache<NSURL, NSData> = {
        let cache = NSCache<NSURL, NSData>()
        cache.totalCostLimit = 48 * 1024 * 1024
        return cache
    }()
    @ObservationIgnored private var load: (@Sendable (URL) async throws -> Data)?
    @ObservationIgnored private var pixels = 2_048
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
    func keep(_ pictures: [ReaderPicture], visible: Set<ReaderPicture>, mayFetch: Set<ReaderPicture>, longestSide: CGFloat,
              place: LetterPlace, load: @escaping @Sendable (URL) async throws -> Data) {
        self.load = load
        self.place = place
        pixels = min(2_600, max(1_600, Int(longestSide.rounded(.up))))
        window = pictures
        // A page that failed while it was only being prepared gets a fresh start when the reader reaches it.
        let arrived = visible.subtracting(self.visible)
        for picture in arrived { page(picture).problem = nil }
        if visible != self.visible { leaving = self.visible }
        self.visible = visible
        self.mayFetch = mayFetch
        for (picture, entry) in tasks where !pictures.contains(picture) {
            entry.task.cancel()
            tasks[picture] = nil
        }
        for (picture, page) in pages where !pictures.contains(picture) {
            page.picture = nil
            // It is tried again when it comes near.
            page.problem = nil
            if page.lacksLetters || page.borrowsStandIn, !leaving.contains(picture) {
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
        for picture in window where mayFetch.contains(picture) || files.object(forKey: picture.art as NSURL) != nil {
            start(picture)
        }
    }

    /// The reader has left the screen: nothing more is fetched or drawn for it.
    func pause() {
        for entry in tasks.values { entry.task.cancel() }
        tasks = [:]
    }

    /// Try again on one page.
    func retry(_ picture: ReaderPicture) {
        page(picture).problem = nil
        start(picture)
    }

    /// The connection is back: every page in the window that is missing loads by itself.
    func retryMissing() {
        for picture in window { retry(picture) }
    }

    /// Loads a page's small copy for the scrubber or the page chooser, without holding the full picture.
    func loadStandIn(_ picture: ReaderPicture, load: @escaping @Sendable (URL) async throws -> Data) async {
        if page(picture).standIn != nil, !page(picture).borrowsStandIn { return standIns.use(picture) }
        guard tasks[picture] == nil else { return }
        do {
            let file = try await file(at: picture.art, load: load)
            let small: UIImage
            var hasLetters = true
            if let letters = picture.letters {
                hasDrawnLetters = true
                let made = try await LetteredPicture.make(from: file, letters: letters, place: place, onlySmall: true)
                small = UIImage(cgImage: made.small)
                hasLetters = made.hasLetters
            } else {
                small = try await Self.decode(file, pixels: LetteredPicture.smallPixels)
            }
            // The page itself may have come first.
            guard !Task.isCancelled, page(picture).picture == nil else { return }
            keepStandIn(small, for: picture)
            page(picture).lacksLetters = !hasLetters
        } catch {
            // The thumbnail keeps its page number; the page itself reports a problem when it is opened.
        }
    }

    /// Memory is short: keep only the pages on screen, and the small copies used last, which the page chooser may be
    /// showing. The others are decoded again when they come near.
    func trim() {
        for (picture, page) in pages where !visible.contains(picture) { page.picture = nil }
        letGoOfStandIns(downTo: RecentPages<ReaderPicture>.limit / 2)
        Task { await LetterEngine.shared.letGo() }
    }

    private func keepStandIn(_ small: UIImage, for picture: ReaderPicture) {
        let page = page(picture)
        page.standIn = small
        page.borrowsStandIn = false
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

    /// `again` asks once more for the letters of a page that shows its art without them.
    private func start(_ picture: ReaderPicture, again: Bool = false) {
        let page = page(picture)
        guard let load, tasks[picture] == nil, page.problem == nil,
              page.picture == nil || again || isOutgrown(page, picture) else { return }
        let id = UUID()
        let pixels = pixels
        let place = place.looking(close: place.isClose && visible.contains(picture))
        if picture.letters != nil { hasDrawnLetters = true }
        let task = Task { [weak self] in
            do {
                guard let file = try await self?.file(at: picture.art, load: load) else { return }
                if let letters = picture.letters {
                    let made = try await LetteredPicture.make(from: file, letters: letters, place: place)
                    self?.finish(picture, id: id, made: made, place: place)
                } else {
                    let whole = try await Self.decode(file, pixels: pixels)
                    let small = try await Self.decode(file, pixels: LetteredPicture.smallPixels)
                    self?.finish(picture, id: id, whole: whole, standIn: small)
                }
            } catch {
                self?.fail(picture, id: id, error: error)
            }
        }
        tasks[picture] = (id, task)
    }

    /// A page with letters is drawn for its place, and again when that changed: the screen turned, or somebody came
    /// closer. It keeps its picture until then.
    private func isOutgrown(_ page: ReaderPageImage, _ picture: ReaderPicture) -> Bool {
        guard picture.letters != nil, let drawn = page.place, let size = page.picture?.size, size.height > 0 else { return false }
        let isOnScreen = visible.contains(picture)
        return !place.looking(close: place.isClose && isOnScreen)
            .isServed(by: drawn, aspect: Double(size.width / size.height), isOnScreen: isOnScreen)
    }

    private func finish(_ picture: ReaderPicture, id: UUID, made: LetteredPicture, place: LetterPlace) {
        guard tasks[picture]?.id == id else { return }
        let page = page(picture)
        page.place = place
        if page.picture != nil, !page.lacksLetters, !made.hasLetters {
            // The letters it has are better than none, if they are a little coarse.
            tasks[picture] = nil
            return
        }
        page.lacksLetters = !made.hasLetters
        finish(picture, id: id, whole: UIImage(cgImage: made.picture ?? made.small), standIn: UIImage(cgImage: made.small))
        // The page moved on while it was being drawn.
        if isOutgrown(page, picture) { start(picture) }
    }

    private func finish(_ picture: ReaderPicture, id: UUID, whole: UIImage, standIn: UIImage) {
        guard tasks[picture]?.id == id else { return }
        tasks[picture] = nil
        let page = page(picture)
        keepStandIn(standIn, for: picture)
        page.picture = whole
        page.problem = nil
        if pageAspect == nil, whole.size.height > 0 {
            pageAspect = Double(whole.size.width / whole.size.height)
        }
    }

    private func fail(_ picture: ReaderPicture, id: UUID, error: Error) {
        // A task that was replaced or cancelled has nothing to say about the page.
        guard tasks[picture]?.id == id else { return }
        tasks[picture] = nil
        guard !PageLoadProblem.isCancellation(error) else { return }
        let page = page(picture)
        // A picture that was only to be drawn anew stays as it is.
        if page.picture == nil { page.problem = PageLoadProblem(error) } else { page.place = place }
    }

    private func file(at url: URL, load: @Sendable (URL) async throws -> Data) async throws -> Data {
        if let held = files.object(forKey: url as NSURL) { return held as Data }
        let data: Data
        do {
            data = try await load(url)
        } catch {
            try Task.checkCancellation()
            // Without any connection a second try is no use; `retryMissing` comes when it is back.
            guard !PageLoadProblem.isCancellation(error), PageLoadProblem(error) != .offline else { throw error }
            // One quiet second try: a dropped connection is common and says nothing about the page.
            try await Task.sleep(for: .milliseconds(700))
            data = try await load(url)
        }
        files.setObject(data as NSData, forKey: url as NSURL, cost: data.count)
        return data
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
