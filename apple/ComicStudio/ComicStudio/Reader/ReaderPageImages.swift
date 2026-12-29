import Foundation
import ImageIO
import Network
import Observation
import SwiftUI
import UIKit

/// One page's artwork as far as the reader has it.
@MainActor
@Observable
final class ReaderPageImage {
    /// The page at the size the screen shows it, while it is in the reading window.
    fileprivate(set) var picture: UIImage?
    /// A small copy, kept once a page has been loaded, on a long comic for the pages used last: the page while its
    /// picture is decoded again, and the thumbnail in the scrubber and the page chooser.
    fileprivate(set) var standIn: UIImage?
    fileprivate(set) var problem: PageLoadProblem?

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

    @ObservationIgnored private var pages: [URL: ReaderPageImage] = [:]
    @ObservationIgnored private var tasks: [URL: (id: UUID, task: Task<Void, Never>)] = [:]
    @ObservationIgnored private var window: [URL] = []
    @ObservationIgnored private var visible: Set<URL> = []
    @ObservationIgnored private var standIns = RecentPages<URL>()
    @ObservationIgnored private var mayFetch: Set<URL> = []
    /// Downloaded files of recent pages, so turning back never needs the network again. The system empties it under
    /// memory pressure.
    @ObservationIgnored private let files: NSCache<NSURL, NSData> = {
        let cache = NSCache<NSURL, NSData>()
        cache.totalCostLimit = 48 * 1024 * 1024
        return cache
    }()
    @ObservationIgnored private var load: (@Sendable (URL) async throws -> Data)?
    @ObservationIgnored private var pixels = 2_048

    private static let standInPixels = 480

    /// The page at `url`. Reading it starts nothing.
    func page(_ url: URL) -> ReaderPageImage {
        if let known = pages[url] { return known }
        let page = ReaderPageImage()
        pages[url] = page
        return page
    }

    /// Holds `urls` decoded, nearest need first, and lets every other picture go. `visible` are the ones on screen. A
    /// page not in `mayFetch` is prepared only when its file is already here.
    func keep(_ urls: [URL], visible: Set<URL>, mayFetch: Set<URL>, longestSide: CGFloat,
              load: @escaping @Sendable (URL) async throws -> Data) {
        self.load = load
        pixels = min(2_600, max(1_600, Int(longestSide.rounded(.up))))
        window = urls
        // A page that failed while it was only being prepared gets a fresh start when the reader reaches it.
        for url in visible.subtracting(self.visible) { page(url).problem = nil }
        self.visible = visible
        self.mayFetch = mayFetch
        for (url, entry) in tasks where !urls.contains(url) {
            entry.task.cancel()
            tasks[url] = nil
        }
        for (url, page) in pages where !urls.contains(url) {
            page.picture = nil
            // It is tried again when it comes near.
            page.problem = nil
        }
        resume()
    }

    /// The pages in the window that are missing are prepared, as far as they may be fetched.
    func resume() {
        for url in window where mayFetch.contains(url) || files.object(forKey: url as NSURL) != nil { start(url) }
    }

    /// The reader has left the screen: nothing more is fetched or decoded for it.
    func pause() {
        for entry in tasks.values { entry.task.cancel() }
        tasks = [:]
    }

    /// Try again on one page.
    func retry(_ url: URL) {
        page(url).problem = nil
        start(url)
    }

    /// The connection is back: every page in the window that is missing loads by itself.
    func retryMissing() {
        for url in window { retry(url) }
    }

    /// Loads a page's small copy for the scrubber or the page chooser, without holding the full picture.
    func loadStandIn(_ url: URL, load: @escaping @Sendable (URL) async throws -> Data) async {
        if page(url).standIn != nil { return standIns.use(url) }
        guard tasks[url] == nil else { return }
        do {
            let file = try await file(at: url, load: load)
            let small = try await Self.decode(file, pixels: Self.standInPixels)
            guard !Task.isCancelled else { return }
            keepStandIn(small, for: url)
        } catch {
            // The thumbnail keeps its page number; the page itself reports a problem when it is opened.
        }
    }

    /// Memory is short: keep only the pages on screen, and the small copies used last, which the page chooser may be
    /// showing. The others are decoded again when they come near.
    func trim() {
        for (url, page) in pages where !visible.contains(url) { page.picture = nil }
        letGoOfStandIns(downTo: RecentPages<URL>.limit / 2)
    }

    private func keepStandIn(_ small: UIImage, for url: URL) {
        page(url).standIn = small
        standIns.use(url)
        letGoOfStandIns(downTo: RecentPages<URL>.limit)
    }

    /// The pages in the window keep theirs, so a turn never starts on an empty page.
    private func letGoOfStandIns(downTo limit: Int) {
        for url in standIns.letGo(downTo: limit, needed: Set(window)) { pages[url]?.standIn = nil }
    }

    /// Another book, or none.
    func clear() {
        pause()
        pages = [:]
        window = []
        visible = []
        standIns = RecentPages()
        mayFetch = []
        files.removeAllObjects()
        pageAspect = nil
    }

    private func start(_ url: URL) {
        let page = page(url)
        guard let load, tasks[url] == nil, page.picture == nil, page.problem == nil else { return }
        let id = UUID()
        let pixels = pixels
        let task = Task { [weak self] in
            do {
                guard let file = try await self?.file(at: url, load: load) else { return }
                let picture = try await Self.decode(file, pixels: pixels)
                let small = try await Self.decode(file, pixels: Self.standInPixels)
                self?.finish(url, id: id, picture: picture, standIn: small)
            } catch {
                self?.fail(url, id: id, error: error)
            }
        }
        tasks[url] = (id, task)
    }

    private func finish(_ url: URL, id: UUID, picture: UIImage, standIn: UIImage) {
        guard tasks[url]?.id == id else { return }
        tasks[url] = nil
        let page = page(url)
        keepStandIn(standIn, for: url)
        page.picture = picture
        page.problem = nil
        if pageAspect == nil, picture.size.height > 0 {
            pageAspect = Double(picture.size.width / picture.size.height)
        }
    }

    private func fail(_ url: URL, id: UUID, error: Error) {
        // A task that was replaced or cancelled has nothing to say about the page.
        guard tasks[url]?.id == id else { return }
        tasks[url] = nil
        guard !PageLoadProblem.isCancellation(error) else { return }
        page(url).problem = PageLoadProblem(error)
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
