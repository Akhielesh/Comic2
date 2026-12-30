import Foundation
import Network
import Observation
import SwiftUI
import UIKit

/// What a page's picture is made of: its art, and the letters the app paints over it, where the art has none. Or it is a
/// sheet the app draws whole, from the art and other pictures. Two pages can share their art, and one page has other
/// letters in another language.
struct ReaderPicture: Hashable, Sendable {
    /// The page's own drawing; nil for a page that is made only of other pictures.
    let art: URL?
    var letters: LetterSource?
    var sheet: PageSheet?
    /// Smaller copies of the art, where the publication has them. They are the same page, so they do not count when two
    /// pictures are compared: whatever a page was made from is found under its own file.
    var small: URL?
    var medium: URL?

    static func == (one: Self, other: Self) -> Bool {
        one.art == other.art && one.letters == other.letters && one.sheet == other.sheet
    }

    func hash(into hasher: inout Hasher) {
        hasher.combine(art)
        hasher.combine(letters)
        hasher.combine(sheet)
    }

    /// Whose words and which page the app draws here; nil for a finished picture.
    var drawn: LetterSource? { sheet?.letters ?? letters }

    /// Its pictures besides the art. They have no smaller copies.
    var others: [URL] { (sheet?.pictures ?? []).map(\.url).filter { $0 != art } }

    /// Every file it can be made from.
    var files: [URL] { PageFile.allCases.compactMap(url(of:)) + others }

    /// Frames that each have a picture of their own leave nothing to see of the page's drawing.
    var showsArt: Bool { art != nil && sheet?.pictures.contains { $0.url == art } != false }

    /// Without its other pictures the art is not the page, so a small copy of the art cannot stand in for it.
    var isArtAlone: Bool { showsArt && others.isEmpty }

    /// The file it has where `wanted` is asked for.
    func nearest(to wanted: PageFile) -> PageFile {
        switch wanted {
        case .small where small != nil || !isArtAlone: return .small
        case .medium where medium != nil: return .medium
        default: return .full
        }
    }

    func url(of file: PageFile) -> URL? {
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
        guard !isWithheld, imageURL != nil || sheet != nil else { return nil }
        return ReaderPicture(art: imageURL, letters: needsWebRenderer ? nil : letters, sheet: sheet, small: smallImageURL,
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
    /// Its letters, or the page as a whole, could not be drawn. The picture is the art alone, which is not the page: the
    /// reader shows the way to its original layout with it.
    fileprivate(set) var lacksLetters = false
    /// Where the panels are on a sheet the app has drawn, by their names.
    fileprivate(set) var panels: [SheetDrawing.Panel] = []
    /// Where the balloons are that the app has lettered on this picture. They go with it: a picture that is borrowed from
    /// another language has none of this page's.
    fileprivate(set) var lines: [LetterDrawing.Line] = []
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
    var isSettled: Bool { picture != nil || problem != nil || restsOnStandIn || lacksLetters }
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
    /// Every page's own, as far as it has been seen: the place it has in a column, also once its picture is let go.
    private(set) var shapes: [ReaderPicture: Double] = [:]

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
    @ObservationIgnored private var fetchesFramesAhead = true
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
        if page.picture == nil, page.standIn == nil, let drawn = picture.drawn {
            let before = pages.filter {
                $0.key.art == picture.art && $0.key.drawn?.page == drawn.page && $0.key.others == picture.others
                    && !$0.value.lacksLetters
            }.values
            // Views read the small copy: it is written only when there is one to borrow.
            if let old = before.first(where: { $0.picture != nil }) ?? before.first(where: { $0.standIn != nil }) {
                page.standIn = old.picture ?? old.standIn
                page.panels = old.panels
                page.borrowsStandIn = true
            }
        }
        return page
    }

    /// Whether the page shows its original layout's button: only the web can put it together, or it could not be drawn
    /// here.
    func needsOriginal(_ page: PublishedBookPage) -> Bool {
        page.needsWebRenderer || page.picture.map { self.page($0).lacksLetters } == true
    }

    /// Where the page's panels and balloons are on the picture it shows.
    func places(of page: PublishedBookPage) -> SheetPlaces {
        guard let picture = page.picture else { return .none }
        let shown = self.page(picture)
        // Frames are places on the finished page. Alone, its drawing has them elsewhere.
        let panels: SheetPlaces = picture.sheet != nil && !shown.lacksLetters ? SheetPlaces(page.panelNames, on: shown.panels)
            : page.isFramed ? .none : .measured
        return picture.drawn.map { panels.with(shown.lines, of: page.id, in: $0.language) } ?? panels
    }

    /// The page's panels in reading order, on the picture it shows.
    func panels(of page: PublishedBookPage) -> [NarrationPlace] { places(of: page).places(of: page.panels) }

    /// Holds `pictures` ready, nearest need first, and lets every other one go. `visible` are the ones on screen, which
    /// `place` tells about. A page not in `mayFetch` is prepared only when its file is already here.
    func keep(_ pictures: [ReaderPicture], visible: Set<ReaderPicture>, mayFetch: Set<ReaderPicture>,
              visibleFile: PageFile, neighbourFile: PageFile, fetchesFramesAhead: Bool, longestSide: CGFloat,
              place: LetterPlace, from source: PublicationContentSource) {
        self.source = source
        self.place = place
        self.visibleFile = visibleFile
        self.neighbourFile = neighbourFile
        self.fetchesFramesAhead = fetchesFramesAhead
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
            if page.picture != nil { page.picture = nil }
            page.restsOnStandIn = false
            // It is tried again when it comes near.
            if page.problem != nil { page.problem = nil }
            page.trouble = nil
            if page.lacksLetters || page.borrowsStandIn || page.hasLargeStandIn, !leaving.contains(picture) {
                page.standIn = nil
                page.panels = []
                page.lines = []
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
        let hasArt = [.full, wanted(picture)].contains { picture.url(of: $0).flatMap(held) != nil }
        return (hasArt || !picture.showsArt) && picture.others.allSatisfy { held($0) != nil }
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
            let made = try await standIn(of: picture, pixels: LetteredPicture.smallPixels) { [weak self] url in
                guard let self else { throw CancellationError() }
                return try await self.thumbnailFile(at: url, of: picture, from: source)
            }
            // The page itself may have come first.
            guard !Task.isCancelled, page(picture).picture == nil else { return }
            let page = page(picture)
            keepStandIn(made, for: picture)
            if let problem = page.problem { settle(picture, after: problem) }
        } catch {
            // The thumbnail keeps its page number; the page itself reports a problem when it is opened.
        }
    }

    private func thumbnailFile(at url: URL, of picture: ReaderPicture, from source: PublicationContentSource) async throws -> Data {
        if let own = await here(url, from: source) { return own }
        if url == picture.art { return try await copy(.small, of: picture, from: source).data }
        // The page's other pictures have no smaller file, and in Low Data Mode a thumbnail is not worth theirs.
        guard fetchesFramesAhead else { throw Rests() }
        return try await file(at: url, load: source.loadArtwork)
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

    private func keepStandIn(_ made: LetteredPicture, for picture: ReaderPicture, isLarge: Bool = false) {
        let page = page(picture)
        page.standIn = UIImage(cgImage: made.small)
        page.lacksLetters = !made.hasLetters
        page.panels = made.panels
        page.lines = made.lines
        page.borrowsStandIn = false
        page.hasLargeStandIn = isLarge
        if shapes[picture] == nil { noteShape(of: made.small, as: picture) }
        standIns.use(picture)
        letGoOfStandIns(downTo: RecentPages<ReaderPicture>.limit)
    }

    /// The pages in the window keep theirs, so a turn never starts on an empty page.
    private func letGoOfStandIns(downTo limit: Int) {
        for picture in standIns.letGo(downTo: limit, needed: Set(window)) {
            pages[picture]?.standIn = nil
            pages[picture]?.panels = []
            pages[picture]?.lines = []
        }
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
        shapes = [:]
    }

    deinit {
        // The reader has closed. Another window that is reading starts the engine again by itself.
        if hasDrawnLetters { Task { await LetterEngine.shared.letGo() } }
    }

    /// The file to show a page from now.
    private func wanted(_ picture: ReaderPicture) -> PageFile {
        if visible.contains(picture) { return picture.nearest(to: visibleFile) }
        return picture.nearest(to: picture.isArtAlone || fetchesFramesAhead ? neighbourFile : .small)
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
        if picture.drawn != nil { hasDrawnLetters = true }
        let task = Task { [weak self] in
            do {
                guard let self else { return }
                let (made, kind) = try await self.make(picture, wanted: wanted, pixels: pixels, place: place, from: source)
                self.finish(picture, id: id, made: made, place: place, file: kind)
            } catch is Rests {
                self?.finishWithStandIn(picture, id: id)
            } catch {
                self?.fail(picture, id: id, error: error)
            }
        }
        tasks[picture] = (id, task)
    }

    /// The page as it is shown, and which of its art's files it was made from.
    private func make(_ picture: ReaderPicture, wanted: PageFile, pixels: Int, place: LetterPlace,
                      from source: PublicationContentSource) async throws -> (LetteredPicture, PageFile) {
        if let sheet = picture.sheet,
           let drawn = try await draw(sheet, of: picture, wanted: wanted, place: place, from: source) { return drawn }
        let (file, kind) = try await bestFile(of: picture, wanted: wanted, from: source)
        if let letters = picture.letters {
            return (try await LetteredPicture.make(from: file, letters: letters, place: place), kind)
        }
        var side = pixels
        if place.alone?.isColumn == true {
            // A fling through a comic that is on the device passes pages faster than they are decoded.
            try Task.checkCancellation()
            side = try place.longestSide(aspect: ArtSource(file).aspect, usual: pixels)
        }
        // A sheet that the app could not draw shows its art, and says so.
        return (try await LetteredPicture.art(from: file, pixels: side, isPage: picture.sheet == nil), kind)
    }

    /// The page needs a file that it is not to have for now. Its small copy is all there is, if it has one.
    private struct Rests: Error {}

    /// Which of its files the page's own drawing came from.
    @MainActor
    private final class ArtFile { var kind = PageFile.full }

    /// The page drawn whole, once every picture on it is here. nil when the app cannot draw it and has its art to show.
    private func draw(_ sheet: PageSheet, of picture: ReaderPicture, wanted: PageFile, place: LetterPlace,
                      from source: PublicationContentSource) async throws -> (LetteredPicture, PageFile)? {
        let art = ArtFile()
        do {
            let made = try await SheetPicture.make(sheet, place: place) { [weak self] url in
                guard let self else { throw CancellationError() }
                return try await self.sheetFile(at: url, of: picture, wanted: wanted, art: art, from: source)
            }
            return (made, art.kind)
        } catch SheetPicture.Problem.cannot where picture.art != nil {
            return nil
        } catch SheetPicture.Problem.unreadable(let name) {
            // Try again asks for it anew.
            for url in [sheet.url(of: name), picture.small, picture.medium].compactMap({ $0 }) {
                files.removeObject(forKey: url as NSURL)
            }
            throw URLError(.cannotDecodeContentData)
        }
    }

    private func sheetFile(at url: URL, of picture: ReaderPicture, wanted: PageFile, art: ArtFile,
                           from source: PublicationContentSource) async throws -> Data {
        if url == picture.art {
            let best = try await bestFile(of: picture, wanted: wanted, from: source)
            art.kind = best.kind
            return best.data
        }
        if let own = await here(url, from: source) { return own }
        guard wanted != .small else { throw Rests() }
        return try await file(at: url, load: source.loadArtwork)
    }

    /// What to draw the page from: its own file when that is on the device, whatever was asked for. A page without a
    /// picture takes its medium copy when that is in memory, and its own file follows where that is wanted. While another
    /// one is downloaded the small copy stands in, and in Low Data Mode that is all a neighbour gets.
    private func bestFile(of picture: ReaderPicture, wanted: PageFile,
                          from source: PublicationContentSource) async throws -> (data: Data, kind: PageFile) {
        guard let art = picture.art else { throw SheetPicture.Problem.cannot(.picture) }
        if let own = await here(art, from: source) { return (own, .full) }
        try Task.checkCancellation()
        if wanted == .medium || page(picture).picture == nil, let medium = picture.medium.flatMap(held) { return (medium, .medium) }
        look(at: picture, from: source)
        // The small copy asks first.
        await Task.yield()
        try Task.checkCancellation()
        switch wanted {
        case .small: throw Rests()
        case .medium: return try await copy(.medium, of: picture, from: source)
        case .full: return (try await file(at: art, load: source.loadArtwork), .full)
        }
    }

    /// A file that is on this device already.
    private func here(_ url: URL, from source: PublicationContentSource) async -> Data? {
        if let held = held(url) { return held }
        guard let own = await source.artworkHere(url) else { return nil }
        hold(own, at: url)
        return own
    }

    // MARK: Small copies

    /// The small copy stands in as soon as it is there, and is thrown away when the page came first.
    private func look(at picture: ReaderPicture, from source: PublicationContentSource) {
        let page = page(picture)
        guard picture.isArtAlone, let small = picture.small, looks[picture] == nil, page.picture == nil,
              !page.hasOwnStandIn else { return }
        let id = UUID()
        let task = Task { [weak self] in
            let made = try? await self?.standIn(of: picture, pixels: Self.standInPixels) { [weak self] _ in
                guard let self else { throw CancellationError() }
                return try await self.file(at: small, load: source.loadGlimpse)
            }
            self?.finishLook(picture, id: id, made: made)
        }
        looks[picture] = (id, task)
    }

    private func finishLook(_ picture: ReaderPicture, id: UUID, made: LetteredPicture?) {
        guard looks[picture]?.id == id else { return }
        looks[picture] = nil
        let page = page(picture)
        // Art without its letters is not the page: then the page is waited for.
        if page.picture == nil, let made, made.hasLetters {
            keepStandIn(made, for: picture, isLarge: true)
            noteAspect(of: made.small)
            if tasks[picture] == nil, page.trouble == nil { page.restsOnStandIn = true }
        }
        if let trouble = page.trouble { settle(picture, after: trouble) }
    }

    /// The page's small copy, from the files that `load` gives.
    private func standIn(of picture: ReaderPicture, pixels: Int,
                         load: @escaping @Sendable (URL) async throws -> Data) async throws -> LetteredPicture {
        if picture.drawn != nil { hasDrawnLetters = true }
        if let sheet = picture.sheet {
            do {
                return try await SheetPicture.make(sheet, place: place, onlySmall: true, smallPixels: pixels, file: load)
            } catch SheetPicture.Problem.cannot where picture.art != nil {}
        }
        guard let art = picture.art else { throw URLError(.badURL) }
        let file = try await load(art)
        guard let letters = picture.letters else {
            return try await LetteredPicture.art(from: file, smallPixels: pixels, isPage: picture.sheet == nil)
        }
        return try await LetteredPicture.make(from: file, letters: letters, place: place, onlySmall: true, smallPixels: pixels)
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
        guard picture.drawn != nil, let drawn = page.place, let size = page.picture?.size, size.height > 0 else { return false }
        let isOnScreen = visible.contains(picture)
        return !place.looking(close: place.isClose && isOnScreen)
            .isServed(by: drawn, aspect: Double(size.width / size.height), isOnScreen: isOnScreen)
    }

    private func finish(_ picture: ReaderPicture, id: UUID, made: LetteredPicture, place: LetterPlace, file: PageFile) {
        guard tasks[picture]?.id == id else { return }
        tasks[picture] = nil
        let page = page(picture)
        page.place = place
        // The letters it has are better than none, if they are a little coarse.
        if page.picture != nil, !page.lacksLetters, !made.hasLetters { return }
        looks.removeValue(forKey: picture)?.task.cancel()
        keepStandIn(made, for: picture)
        page.picture = UIImage(cgImage: made.picture ?? made.small)
        page.file = file
        page.problem = nil
        page.tries = 0
        noteAspect(of: made.picture ?? made.small)
        noteShape(of: made.picture ?? made.small, as: picture)
        // The page moved on while it was being drawn, or somebody came closer to it.
        start(picture)
    }

    private func noteAspect(of picture: CGImage) {
        guard pageAspect == nil, picture.height > 0 else { return }
        pageAspect = Double(picture.width) / Double(picture.height)
    }

    /// The same page made at another size is a pixel wider or narrower, which is no other shape.
    private func noteShape(of image: CGImage, as picture: ReaderPicture) {
        guard image.width > 0, image.height > 0 else { return }
        let shape = Double(image.width) / Double(image.height)
        if let known = shapes[picture], abs(shape / known - 1) < 0.002 { return }
        shapes[picture] = shape
    }

    private func fail(_ picture: ReaderPicture, id: UUID, error: Error) {
        // A task that was replaced or cancelled has nothing to say about the page.
        guard tasks[picture]?.id == id else { return }
        tasks[picture] = nil
        guard let problem = PageLoadProblem(error, isOnScreen: visible.contains(picture)) else { return }
        let page = page(picture)
        if case .cannot? = error as? SheetPicture.Problem {
            // There is no art to show either, only the way to its original layout.
            page.lacksLetters = page.picture == nil
            return
        }
        if page.picture != nil {
            // A picture that was only to be drawn anew stays as it is. New links draw it after all.
            if !(error is OwnComicFiles.NoLink) { page.place = place }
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
        guard let art = picture.art else { throw URLError(.badURL) }
        if picture.url(of: kind) != art {
            do {
                return (try await file(at: picture.url(of: kind) ?? art, load: source.loadGlimpse), kind)
            } catch {
                try Task.checkCancellation()
                guard !PageLoadProblem.isCancellation(error), PageLoadProblem(error) != .offline else { throw error }
            }
        }
        return (try await file(at: art, load: source.loadArtwork), .full)
    }

    private func file(at url: URL, load: @Sendable (URL) async throws -> Data) async throws -> Data {
        if let held = held(url) { return held }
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

    private func held(_ url: URL) -> Data? { files.object(forKey: url as NSURL) as Data? }

    private func hold(_ data: Data, at url: URL) {
        files.setObject(data as NSData, forKey: url as NSURL, cost: data.count)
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
