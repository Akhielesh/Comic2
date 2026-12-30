import ImageIO
import UIKit

/// A cover at the size it is drawn: the picture in the app for a Studio Original, otherwise the published cover.
struct CoverRequest: Hashable, Sendable {
    /// The picture's name in the asset catalog, tried first.
    let asset: String?
    let url: URL?
    /// The longer side, in pixels.
    let pixels: Int
    /// The published cover's smaller file, where that one is sharp enough.
    let small: URL?

    init(comic: LibraryComic, longEdge: CGFloat, displayScale: CGFloat) {
        asset = comic.isOriginal ? "Cover-" + comic.id : nil
        url = comic.cover
        let pixels = CoverCacheLedger.pixels(for: Double(longEdge * displayScale))
        self.pixels = pixels
        small = CoverSize.smallCopy(for: comic, pixels: pixels)
    }

    fileprivate var picture: String { "\(asset ?? "")|\(url?.absoluteString ?? "")" }
    fileprivate var key: NSString { "\(picture)|\(pixels)" as NSString }
}

/// Loads covers so shelves scroll smoothly: each is decoded off the main thread at the size it is drawn, kept in
/// memory while there is room, and its file kept on the device (`CoverFiles`), so a cover is downloaded once, and in the
/// smaller of its two files where that will do (`CoverSize`). The same cover asked for twice at once is loaded once.
@MainActor
final class CoverImageLoader {
    static let shared = CoverImageLoader()

    private enum Outcome: Sendable {
        case image(UIImage)
        /// The cover's smaller file, which was here, in a place that needs the larger: a later try may bring that.
        case softer(UIImage)
        /// There is no such picture; asking again would get the same answer.
        case missing
        /// The network did not answer; a later try may.
        case unanswered
    }

    private let memory = NSCache<NSString, UIImage>()
    private let files = CoverFiles()
    private var loading: [CoverRequest: Task<Outcome, Never>] = [:]
    private var missing: Set<CoverRequest> = []
    /// Covers that did not come and may come at the next try.
    private var unanswered: Set<CoverRequest> = []
    /// Covers whose smaller file is not there. Their larger one is asked for at once until the app starts again.
    private var withoutSmall: Set<URL> = []
    /// Covers of what opens from its link alone. They are only held in memory.
    private var untraced: Set<URL> = []
    /// The sizes each picture has been drawn at, the largest last.
    private var drawn: [String: [CoverRequest]] = [:]
    /// What the screens still held when the covers were let go. It keeps none of them.
    private var inUse: [CoverRequest: Held] = [:]

    private struct Held {
        weak var image: UIImage?
    }

    private init() {
        memory.totalCostLimit = 96 * 1_024 * 1_024
        _ = NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification,
                                                   object: nil, queue: .main) { _ in
            Task { @MainActor in CoverImageLoader.shared.letGo() }
        }
    }

    /// The app is in the background: the system leaves it alone for longer when it holds little. The covers are read from
    /// their files again, and the ones on the screen stay with their views. One that has no file here stays too: it would
    /// have to be downloaded again.
    private func letGo() {
        var held: [CoverRequest: Held] = [:]
        var withoutFile: [CoverRequest: UIImage] = [:]
        for request in drawn.values.joined() {
            guard let image = ready(request) else { continue }
            held[request] = Held(image: image)
            if let url = request.url, untraced.contains(url) { withoutFile[request] = image }
        }
        inUse = held
        memory.removeAllObjects()
        for (request, image) in withoutFile { hold(image, for: request) }
    }

    private func hold(_ image: UIImage, for request: CoverRequest) {
        let pixels = image.size.width * image.scale * image.size.height * image.scale
        memory.setObject(image, forKey: request.key, cost: Int(pixels) * 4)
    }

    /// The cover if it is ready now, so a shelf that comes back draws it in its first frame.
    func ready(_ request: CoverRequest) -> UIImage? {
        memory.object(forKey: request.key) ?? inUse[request]?.image
    }

    /// The comic's cover at the largest size that is in memory: for a share sheet, which never waits for one, and for a
    /// place whose own size is on its way.
    func inMemory(_ comic: LibraryComic) -> UIImage? {
        let picture = CoverRequest(comic: comic, longEdge: 1, displayScale: 1).picture
        return drawn[picture]?.reversed().lazy.compactMap { self.ready($0) }.first
    }

    /// These covers are drawn, and their files never kept on this device.
    func keepsNoFile(of covers: [URL]) {
        untraced.formUnion(covers)
    }

    /// Whether a place on screen may still wait for its cover, so that another try is worth drawing it again.
    var lacksCovers: Bool { !unanswered.isEmpty }

    func image(for request: CoverRequest) async -> UIImage? {
        if let image = ready(request) { return image }
        guard !missing.contains(request) else { return nil }
        let task: Task<Outcome, Never>
        if let running = loading[request] {
            task = running
        } else {
            let files = files
            let keeps = request.url.map { !untraced.contains($0) } ?? true
            task = Task.detached(priority: .userInitiated) { await Self.load(request, files: files, keeps: keeps) }
            loading[request] = task
        }
        let outcome = await task.value
        loading[request] = nil
        switch outcome {
        case .image(let image):
            unanswered.remove(request)
            hold(image, for: request)
            if drawn[request.picture]?.contains(request) != true {
                drawn[request.picture] = (drawn[request.picture, default: []] + [request]).sorted { $0.pixels < $1.pixels }
            }
            return image
        case .softer(let image):
            unanswered.insert(request)
            return image
        case .missing:
            unanswered.remove(request)
            missing.insert(request)
            return nil
        case .unanswered:
            unanswered.insert(request)
            return nil
        }
    }

    /// A cover that is on this device already, for what the system shows of a comic. It never asks the network, and
    /// looking for one here does not count as showing it. The comics kept offline are not looked through: the system can
    /// ask while the app is closed, and opening them there would start their checks and downloads.
    nonisolated static func kept(asset: String?, url: URL?, pixels: Int) async -> UIImage? {
        if let asset, let bundled = UIImage(named: asset) { return bundled }
        for file in [url, url.flatMap { CoverSize.smallCopy(of: $0) }] {
            if let name = file.flatMap(CoverCacheLedger.fileName), let kept = await shared.files.kept(name),
               let image = decode(kept, pixels: pixels) { return image }
        }
        return nil
    }

    /// Pull to refresh asks again for covers that were not there.
    func forgetMissing() {
        unanswered.formUnion(missing)
        missing.removeAll()
    }

    nonisolated private static func load(_ request: CoverRequest, files: CoverFiles, keeps: Bool) async -> Outcome {
        if let asset = request.asset, let bundled = UIImage(named: asset) {
            return .image(await larger(than: bundled, for: request, files: files) ?? prepared(bundled, pixels: request.pixels))
        }
        guard let url = request.url, CoverCacheLedger.fileName(for: url) != nil else { return .missing }
        // The larger file serves every place, so when it is here nothing is asked for.
        if let image = await kept(url, pixels: request.pixels, files: files) { return .image(image) }
        if let small = request.small, let image = await kept(small, pixels: request.pixels, files: files) { return .image(image) }
        // The system may have emptied Caches; a comic that is kept on this device still has its cover.
        if let kept = await OfflineReading.keptPicture(at: url), let image = decode(kept, pixels: request.pixels) {
            return .image(image)
        }
        if let small = request.small, await !shared.withoutSmall.contains(url) {
            let outcome = await fetched(small, pixels: request.pixels, files: files, keeps: keeps)
            guard case .missing = outcome else { return outcome }
            await shared.noteWithoutSmall(url)
        }
        let outcome = await fetched(url, pixels: request.pixels, files: files, keeps: keeps)
        // Without a connection a soft cover is better than none.
        if case .unanswered = outcome, request.small == nil, let small = CoverSize.smallCopy(of: url),
           let image = await kept(small, pixels: request.pixels, files: files) { return .softer(image) }
        return outcome
    }

    private func noteWithoutSmall(_ cover: URL) {
        withoutSmall.insert(cover)
    }

    nonisolated private static func kept(_ url: URL, pixels: Int, files: CoverFiles) async -> UIImage? {
        guard let name = CoverCacheLedger.fileName(for: url), let kept = await files.data(named: name) else { return nil }
        if let image = decode(kept, pixels: pixels) { return image }
        await files.remove(name)
        return nil
    }

    nonisolated private static func fetched(_ url: URL, pixels: Int, files: CoverFiles, keeps: Bool) async -> Outcome {
        guard let name = CoverCacheLedger.fileName(for: url) else { return .missing }
        var fetch = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        fetch.httpShouldHandleCookies = false
        do {
            let (data, response) = try await AppTransport.shared.send(fetch)
            guard response.statusCode == 200 else {
                return (400..<500).contains(response.statusCode) && response.statusCode != 429 ? .missing : .unanswered
            }
            guard data.count <= 16 * 1_024 * 1_024, let image = decode(data, pixels: pixels) else {
                return .missing
            }
            if keeps { await files.keep(data, named: name) }
            return .image(image)
        } catch {
            return .unanswered
        }
    }

    nonisolated private static func longEdge(of image: UIImage) -> CGFloat {
        max(image.size.width, image.size.height) * image.scale
    }

    /// The published cover of a Studio Original, where the one in the app is smaller than its place and this device has
    /// the published one already. It is never downloaded for this, and a cover on screen is never changed for it.
    nonisolated private static func larger(than bundled: UIImage, for request: CoverRequest,
                                           files: CoverFiles) async -> UIImage? {
        guard longEdge(of: bundled) < CGFloat(request.pixels), let url = request.url,
              let name = CoverCacheLedger.fileName(for: url) else { return nil }
        var kept = await files.data(named: name)
        if kept == nil { kept = await OfflineReading.keptPicture(at: url) }
        guard let image = kept.flatMap({ decode($0, pixels: request.pixels) }),
              longEdge(of: image) > longEdge(of: bundled) else { return nil }
        return image
    }

    /// The picture in the app, decoded at the size it is drawn and never enlarged.
    nonisolated private static func prepared(_ bundled: UIImage, pixels: Int) -> UIImage {
        let share = CGFloat(pixels) / max(1, longEdge(of: bundled))
        if share < 1 {
            let size = CGSize(width: bundled.size.width * share, height: bundled.size.height * share)
            if let smaller = bundled.preparingThumbnail(of: size) { return smaller }
        }
        return bundled.preparingForDisplay() ?? bundled
    }

    /// Decodes at most `pixels` on the longer side, so a shelf of large covers never holds them at full size.
    nonisolated static func decode(_ data: Data, pixels: Int) -> UIImage? {
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: pixels
        ]
        let whole = [kCGImageSourceShouldCache: false] as CFDictionary
        guard let source = CGImageSourceCreateWithData(data as CFData, whole), CGImageSourceGetCount(source) > 0,
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
        return UIImage(cgImage: image)
    }
}

/// The downloaded covers, in the Caches folder, which the system may empty. The app's own index says how large each is
/// and when it was last shown (`CoverCacheLedger`).
actor CoverFiles {
    private static let limit = 150 * 1_024 * 1_024
    private static let index = "index.json"

    private let folder: URL?
    private var ledger = CoverCacheLedger()
    private var isOpen = false
    private var unsaved = 0

    init() {
        #if DEBUG && targetEnvironment(simulator)
        // A UI test starts from its own scenario, not from covers an earlier run left behind.
        if DebugLaunchRoute.isUITestLaunch {
            folder = nil
            return
        }
        #endif
        folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?
            .appendingPathComponent("ComicStudio-Covers", isDirectory: true)
    }

    func data(named name: String) -> Data? {
        open()
        guard let folder, ledger.shown(name, now: Date()) else { return nil }
        guard let data = try? Data(contentsOf: folder.appendingPathComponent(name)) else {
            ledger.removed(name)
            return nil
        }
        unsaved += 1
        if unsaved >= 24 { saveIndex() }
        return data
    }

    /// The file as it is, without counting it as shown.
    func kept(_ name: String) -> Data? {
        open()
        guard let folder, ledger.names.contains(name) else { return nil }
        return try? Data(contentsOf: folder.appendingPathComponent(name))
    }

    func keep(_ data: Data, named name: String) {
        open()
        guard let folder else { return }
        do {
            try data.write(to: folder.appendingPathComponent(name), options: .atomic)
        } catch {
            return
        }
        ledger.stored(name, bytes: data.count, now: Date())
        for old in ledger.trim(toFit: Self.limit) {
            try? FileManager.default.removeItem(at: folder.appendingPathComponent(old))
        }
        saveIndex()
    }

    func remove(_ name: String) {
        guard let folder else { return }
        try? FileManager.default.removeItem(at: folder.appendingPathComponent(name))
        ledger.removed(name)
        saveIndex()
    }

    /// Reads the index once, and deletes any file it does not list, so nothing stays outside the limit.
    private func open() {
        guard !isOpen, let folder else { return }
        isOpen = true
        let files = FileManager.default
        try? files.createDirectory(at: folder, withIntermediateDirectories: true)
        if let data = try? Data(contentsOf: folder.appendingPathComponent(Self.index)),
           let kept = try? JSONDecoder().decode(CoverCacheLedger.self, from: data) {
            ledger = kept
        }
        let known = ledger.names
        for name in (try? files.contentsOfDirectory(atPath: folder.path)) ?? []
        where name != Self.index && !known.contains(name) {
            try? files.removeItem(at: folder.appendingPathComponent(name))
        }
    }

    private func saveIndex() {
        unsaved = 0
        guard let folder, let data = try? JSONEncoder().encode(ledger) else { return }
        try? data.write(to: folder.appendingPathComponent(Self.index), options: .atomic)
    }
}
