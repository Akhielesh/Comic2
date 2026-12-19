import Combine
import Foundation
#if COMIC_STUDIO_PROTOTYPE
import PDFKit
#endif

struct ComicPanel: Identifiable, Codable, Equatable, Sendable {
    var id = UUID()
    var caption = ""
    var artwork = 0
    var imageData: Data? = nil
}

struct ComicPage: Identifiable, Codable, Equatable, Sendable {
    var id = UUID()
    var panels = [ComicPanel()]
}

struct Comic: Identifiable, Codable, Equatable, Sendable {
    var id = UUID()
    var title = "Untitled comic"
    var author = "Me"
    var pages = [ComicPage()]
    var palette = 0
    var pdfFilename: String? = nil
    var lastReadPage = 0
    var updatedAt = Date()
    var pdfPageCount: Int? = nil

    var isImported: Bool { pdfFilename != nil }
    var pageCount: Int { isImported ? (pdfPageCount ?? 0) : pages.count }

    func clampedPage(_ index: Int) -> Int {
        ComicFileRules.clampedPage(index, pageCount: pageCount)
    }
}

/// The comics kept on this device: drafts and imported PDFs (R70). Every build opens them at their saved place and can
/// remove them; only Debug builds (`COMIC_STUDIO_PROTOTYPE`, R1) create, import or change them, and only Debug seeds
/// the sample comic, once per install. The records are read off the main actor after launch (bug 9): `isLoaded` stays
/// false until then, and a save or removal made meanwhile survives the read. File names and the saved-place key are
/// `Kit/OnDevice/ComicFileRules`.
@MainActor
final class ComicStore: ObservableObject {
    @Published private(set) var comics: [Comic] = []
    /// False until the first read from disk finishes. A shelf shows progress until then, never "empty".
    @Published private(set) var isLoaded = false
    @Published var errorMessage: String?

    private let files = FileManager.default
    private let defaults = UserDefaults.standard
    private let root: URL?
    private var savedWhileLoading: [UUID: Comic] = [:]
    private var removedWhileLoading: Set<UUID> = []

    init() {
        let location = Self.shelfLocation()
        root = location.folder
        Task { [weak self] in
            await self?.load(from: location)
        }
    }

    func newComic() -> Comic {
        Comic(pages: [ComicPage(panels: [ComicPanel(), ComicPanel(artwork: 1)])])
    }

    func pdfURL(for comic: Comic) -> URL? {
        guard let root, let name = comic.pdfFilename, name == ComicFileRules.pdfName(for: comic.id) else {
            return nil
        }
        return root.appendingPathComponent(ComicFileRules.pdfFolderName, isDirectory: true)
            .appendingPathComponent(name)
    }

    func markRead(_ id: UUID, page: Int) {
        guard let index = comics.firstIndex(where: { $0.id == id }) else { return }
        let page = comics[index].clampedPage(page)
        guard comics[index].lastReadPage != page else { return }
        comics[index].lastReadPage = page
        defaults.set(page, forKey: ComicFileRules.progressKey(for: id))
    }

    /// Deletes the comic from this device: its record, its imported PDF and its saved place (bug 10). Nothing else
    /// holds a copy, so the shelf asks first. Throws, and keeps the comic, when its record cannot be deleted.
    func remove(_ id: UUID) throws {
        let folder = try storageFolder()
        try Self.removeIfPresent(folder.appendingPathComponent(ComicFileRules.documentName(for: id)))
        // The record is gone, so the shelf no longer lists the comic. A PDF that fails to delete only takes space.
        try? Self.removeIfPresent(folder.appendingPathComponent(ComicFileRules.pdfFolderName, isDirectory: true)
            .appendingPathComponent(ComicFileRules.pdfName(for: id)))
        defaults.removeObject(forKey: ComicFileRules.progressKey(for: id))
        comics.removeAll { $0.id == id }
        if !isLoaded {
            savedWhileLoading[id] = nil
            removedWhileLoading.insert(id)
        }
    }

    private func storageFolder() throws -> URL {
        guard let root else { throw LibraryError.storageUnavailable }
        return root
    }

    #if COMIC_STUDIO_PROTOTYPE
    @discardableResult
    func save(_ comic: Comic) -> Bool {
        errorMessage = nil
        guard !comic.isImported, !comic.pages.isEmpty,
              comic.pages.allSatisfy({ !$0.panels.isEmpty }) else {
            errorMessage = "A studio comic needs at least one page and one panel per page."
            return false
        }
        var updated = comic
        if updated.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            updated.title = "Untitled comic"
        }
        let previousPage = comics.first { $0.id == comic.id }?.lastReadPage ?? comic.lastReadPage
        updated.lastReadPage = updated.clampedPage(previousPage)
        updated.updatedAt = Date()
        do {
            try write(updated)
            defaults.set(updated.lastReadPage, forKey: ComicFileRules.progressKey(for: updated.id))
            return true
        } catch {
            errorMessage = "Couldn’t save this comic. \(error.localizedDescription)"
            return false
        }
    }

    @discardableResult
    func importPDF(from url: URL) async -> Bool {
        errorMessage = nil
        var copiedFile: URL?
        do {
            let folder = try storageFolder().appendingPathComponent(ComicFileRules.pdfFolderName, isDirectory: true)
            let id = UUID()
            let destination = folder.appendingPathComponent(ComicFileRules.pdfName(for: id))
            copiedFile = destination
            let comic = try await Task.detached(priority: .userInitiated) {
                try Self.copyPDF(from: url, to: destination, id: id)
            }.value
            try write(comic)
            return true
        } catch {
            if let copiedFile { try? files.removeItem(at: copiedFile) }
            errorMessage = "Couldn’t import this PDF. \(error.localizedDescription)"
            return false
        }
    }

    private nonisolated static func copyPDF(from url: URL, to destination: URL, id: UUID) throws -> Comic {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }

        let files = FileManager.default
        try files.createDirectory(at: destination.deletingLastPathComponent(), withIntermediateDirectories: true)
        var coordinationError: NSError?
        var copyError: Error?
        NSFileCoordinator(filePresenter: nil).coordinate(
            readingItemAt: url, options: [], error: &coordinationError
        ) { readableURL in
            do { try files.copyItem(at: readableURL, to: destination) }
            catch { copyError = error }
        }
        if let error = coordinationError { throw error }
        if let error = copyError { throw error }

        guard let pdf = PDFDocument(url: destination), !pdf.isLocked, pdf.pageCount > 0 else {
            throw LibraryError.unreadablePDF
        }
        let title = (pdf.documentAttributes?[PDFDocumentAttribute.titleAttribute] as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let author = pdf.documentAttributes?[PDFDocumentAttribute.authorAttribute] as? String
        let fallbackTitle = url.deletingPathExtension().lastPathComponent
        return Comic(
            id: id, title: title.flatMap { $0.isEmpty ? nil : $0 } ?? fallbackTitle,
            author: author ?? "", pages: [], pdfFilename: destination.lastPathComponent,
            pdfPageCount: pdf.pageCount
        )
    }

    private func write(_ comic: Comic) throws {
        let folder = try storageFolder()
        // The first read may still be creating the folder.
        try files.createDirectory(at: folder, withIntermediateDirectories: true)
        let url = folder.appendingPathComponent(ComicFileRules.documentName(for: comic.id))
        try JSONEncoder().encode(comic).write(to: url, options: .atomic)
        var savedComics = comics.filter { $0.id != comic.id }
        savedComics.insert(comic, at: 0)
        comics = savedComics
        if !isLoaded {
            savedWhileLoading[comic.id] = comic
            removedWhileLoading.remove(comic.id)
        }
    }

    /// Debug builds write the sample comic once per install, on the first read, and only when nothing is saved yet, so
    /// removing it (or everything) never brings it back.
    private nonisolated static func seedingSampleOnFirstRead(
        _ documents: [URL], in folder: URL, seedsSample: Bool, defaults: UserDefaults
    ) -> [URL] {
        let seededKey = "ComicStudio.sampleSeeded"
        guard seedsSample, !defaults.bool(forKey: seededKey) else { return documents }
        defaults.set(true, forKey: seededKey)
        guard documents.isEmpty else { return documents }
        let sample = sampleComic
        let url = folder.appendingPathComponent(ComicFileRules.documentName(for: sample.id))
        guard (try? JSONEncoder().encode(sample).write(to: url, options: .atomic)) != nil else { return documents }
        return [url]
    }

    private nonisolated static var sampleComic: Comic {
        Comic(title: "After the Last Light", author: "Comic Studio", pages: [
            ComicPage(panels: [
                ComicPanel(caption: "Every night, the city blinked first.", artwork: 0),
                ComicPanel(caption: "Tonight the moon sent a signal back.", artwork: 1)
            ]),
            ComicPage(panels: [
                ComicPanel(caption: "I followed it past the last streetlight.", artwork: 2),
                ComicPanel(caption: "At the shore, even the tide held its breath.", artwork: 3)
            ]),
            ComicPage(panels: [
                ComicPanel(caption: "One flash for home. Two for hello.", artwork: 1),
                ComicPanel(caption: "In every window, someone answered.", artwork: 0)
            ])
        ])
    }
    #endif

    // MARK: Reading the shelf

    /// Where the shelf lives: `Application Support/ComicStudio/`, or a UI test's own folder.
    private struct ShelfLocation: Sendable {
        var folder: URL?
        /// Run off the main actor before the first read (a UI test writing its records).
        var prepare: (@Sendable () -> Void)?
        var seedsSample = true
    }

    private struct ShelfRead: Sendable {
        var comics: [Comic] = []
        var problem: String?
    }

    private nonisolated static func shelfLocation() -> ShelfLocation {
        #if DEBUG && targetEnvironment(simulator)
        if let fixture = OnDeviceUITestFixture.fromEnvironment() {
            return ShelfLocation(folder: fixture.folder, prepare: { fixture.prepare() }, seedsSample: false)
        }
        #endif
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
        return ShelfLocation(folder: support?.appendingPathComponent(ComicFileRules.folderName, isDirectory: true))
    }

    private func load(from location: ShelfLocation) async {
        guard let folder = location.folder else {
            errorMessage = "The library couldn’t open. \(LibraryError.storageUnavailable.localizedDescription)"
            isLoaded = true
            return
        }
        let read = await Task.detached(priority: .userInitiated) { () -> ShelfRead in
            location.prepare?()
            return Self.readShelf(at: folder, seedsSample: location.seedsSample)
        }.value
        comics = ComicFileRules.shelfAfterLoad(
            read: read.comics, savedMeanwhile: Array(savedWhileLoading.values), removedMeanwhile: removedWhileLoading,
            updatedAt: \.updatedAt, id: \.id
        )
        savedWhileLoading = [:]
        removedWhileLoading = []
        if let problem = read.problem { errorMessage = problem }
        isLoaded = true
    }

    /// Reads every record in `folder`, with each comic's saved place, newest first. Off the main actor.
    private nonisolated static func readShelf(at folder: URL, seedsSample: Bool) -> ShelfRead {
        let files = FileManager.default
        let defaults = UserDefaults.standard
        do {
            try files.createDirectory(at: folder, withIntermediateDirectories: true)
            let listed = try files.contentsOfDirectory(
                at: folder, includingPropertiesForKeys: nil, options: .skipsHiddenFiles
            ).filter { ComicFileRules.documentID(fromFileName: $0.lastPathComponent) != nil }
            #if COMIC_STUDIO_PROTOTYPE
            let documents = seedingSampleOnFirstRead(listed, in: folder, seedsSample: seedsSample, defaults: defaults)
            #else
            let documents = listed
            #endif

            var comics: [Comic] = []
            var unreadableCount = 0
            let decoder = JSONDecoder()
            for url in documents {
                do {
                    var comic = try decoder.decode(Comic.self, from: Data(contentsOf: url))
                    guard ComicFileRules.documentID(fromFileName: url.lastPathComponent) == comic.id else {
                        throw CocoaError(.fileReadCorruptFile)
                    }
                    let savedPage = defaults.object(forKey: ComicFileRules.progressKey(for: comic.id)) as? Int
                    comic.lastReadPage = comic.clampedPage(savedPage ?? comic.lastReadPage)
                    comics.append(comic)
                } catch let error as CocoaError where error.code == .fileReadNoSuchFile {
                    // Removed since the folder was listed: not a damaged comic.
                    continue
                } catch {
                    unreadableCount += 1
                }
            }
            var read = ShelfRead(comics: ComicFileRules.newestFirst(comics, updatedAt: \.updatedAt, id: \.id))
            if unreadableCount > 0 {
                let noun = unreadableCount == 1 ? "comic" : "comics"
                read.problem = "The library couldn’t open \(unreadableCount) saved \(noun)."
            }
            return read
        } catch {
            return ShelfRead(problem: "The library couldn’t open. \(error.localizedDescription)")
        }
    }

    private nonisolated static func removeIfPresent(_ url: URL) throws {
        do {
            try FileManager.default.removeItem(at: url)
        } catch let error as CocoaError where error.code == .fileNoSuchFile {
            return
        }
    }
}

private enum LibraryError: LocalizedError {
    case storageUnavailable
    #if COMIC_STUDIO_PROTOTYPE
    case unreadablePDF
    #endif

    var errorDescription: String? {
        switch self {
        case .storageUnavailable: return "The app’s storage is unavailable."
        #if COMIC_STUDIO_PROTOTYPE
        case .unreadablePDF: return "Choose an unlocked PDF with at least one page."
        #endif
        }
    }
}
