import Combine
import Foundation
import PDFKit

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
        min(max(0, index), max(0, pageCount - 1))
    }
}

@MainActor
final class ComicStore: ObservableObject {
    @Published private(set) var comics: [Comic] = []
    @Published var errorMessage: String?

    private let files = FileManager.default
    private var root: URL?

    init() {
        do {
            let support = try files.url(
                for: .applicationSupportDirectory, in: .userDomainMask,
                appropriateFor: nil, create: true
            )
            let folder = support.appendingPathComponent("ComicStudio", isDirectory: true)
            try files.createDirectory(at: folder, withIntermediateDirectories: true)
            root = folder
            let documents = try files.contentsOfDirectory(
                at: folder, includingPropertiesForKeys: nil, options: .skipsHiddenFiles
            ).filter { $0.pathExtension == "json" }
            if documents.isEmpty {
                _ = save(Self.sampleComic)
                return
            }

            var unreadableCount = 0
            for url in documents {
                do {
                    var comic = try JSONDecoder().decode(Comic.self, from: Data(contentsOf: url))
                    guard url.deletingPathExtension().lastPathComponent == comic.id.uuidString else {
                        throw CocoaError(.fileReadCorruptFile)
                    }
                    let key = progressKey(comic.id)
                    if let page = UserDefaults.standard.object(forKey: key) as? Int {
                        comic.lastReadPage = comic.clampedPage(page)
                    } else {
                        comic.lastReadPage = comic.clampedPage(comic.lastReadPage)
                    }
                    comics.append(comic)
                } catch {
                    unreadableCount += 1
                }
            }
            comics.sort { $0.updatedAt > $1.updatedAt }
            if unreadableCount > 0 {
                let noun = unreadableCount == 1 ? "comic" : "comics"
                errorMessage = "The library couldn’t open \(unreadableCount) saved \(noun)."
            }
        } catch {
            errorMessage = "The library couldn’t open. \(error.localizedDescription)"
        }
    }

    func newComic() -> Comic {
        Comic(pages: [ComicPage(panels: [ComicPanel(), ComicPanel(artwork: 1)])])
    }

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
            UserDefaults.standard.set(updated.lastReadPage, forKey: progressKey(updated.id))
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
            let folder = try storageFolder().appendingPathComponent("PDFs", isDirectory: true)
            let id = UUID()
            let destination = folder.appendingPathComponent(id.uuidString + ".pdf")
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

    func pdfURL(for comic: Comic) -> URL? {
        guard let root, let name = comic.pdfFilename, name == comic.id.uuidString + ".pdf" else {
            return nil
        }
        return root.appendingPathComponent("PDFs", isDirectory: true).appendingPathComponent(name)
    }

    func markRead(_ id: UUID, page: Int) {
        guard let index = comics.firstIndex(where: { $0.id == id }) else { return }
        let page = comics[index].clampedPage(page)
        guard comics[index].lastReadPage != page else { return }
        comics[index].lastReadPage = page
        UserDefaults.standard.set(page, forKey: progressKey(id))
    }

    private func progressKey(_ id: UUID) -> String {
        "ComicStudio.lastRead." + id.uuidString
    }

    private func storageFolder() throws -> URL {
        guard let root else { throw LibraryError.storageUnavailable }
        return root
    }

    private func write(_ comic: Comic) throws {
        let url = try storageFolder().appendingPathComponent(comic.id.uuidString + ".json")
        try JSONEncoder().encode(comic).write(to: url, options: .atomic)
        var savedComics = comics.filter { $0.id != comic.id }
        savedComics.insert(comic, at: 0)
        comics = savedComics
    }

    private static var sampleComic: Comic {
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
}

private enum LibraryError: LocalizedError {
    case storageUnavailable
    case unreadablePDF

    var errorDescription: String? {
        switch self {
        case .storageUnavailable: return "The app’s storage is unavailable."
        case .unreadablePDF: return "Choose an unlocked PDF with at least one page."
        }
    }
}
