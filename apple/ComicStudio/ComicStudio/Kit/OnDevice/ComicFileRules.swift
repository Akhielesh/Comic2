import Foundation

/// Rules for the comics kept on this device: drafts made with the Debug-only prototype and PDFs imported with it.
/// Every build keeps opening them (R1, R70), so the names and keys here are the ones earlier builds wrote and must never
/// change: a draft or an imported PDF's record is `Application Support/ComicStudio/<UUID>.json`, an imported PDF is
/// `PDFs/<UUID>.pdf` in that folder, and the saved place is the `UserDefaults` integer `ComicStudio.lastRead.<UUID>`
/// (a page index from 0). `<UUID>` is `UUID.uuidString`, upper case.
public enum ComicFileRules {
    /// The folder in Application Support that holds the records.
    public static let folderName = "ComicStudio"
    /// The folder inside it that holds imported PDFs.
    public static let pdfFolderName = "PDFs"
    /// The title an export uses when the comic's title leaves nothing usable.
    public static let untitledExportName = "Untitled comic"

    /// The record file of the comic with this id.
    public static func documentName(for id: UUID) -> String {
        id.uuidString + ".json"
    }

    /// The comic a record file belongs to: only `<UUID>.json`, with the id written as `uuidString` writes it.
    public static func documentID(fromFileName name: String) -> UUID? {
        let suffix = ".json"
        guard name.hasSuffix(suffix) else { return nil }
        let stem = String(name.dropLast(suffix.count))
        guard let id = UUID(uuidString: stem), id.uuidString == stem else { return nil }
        return id
    }

    /// The file name of the imported PDF with this id, inside `pdfFolderName`.
    public static func pdfName(for id: UUID) -> String {
        id.uuidString + ".pdf"
    }

    /// The `UserDefaults` key of the comic's saved place.
    public static func progressKey(for id: UUID) -> String {
        "ComicStudio.lastRead." + id.uuidString
    }

    /// The page to open: a saved page index kept within the comic's pages, 0 when it has none (or a damaged record
    /// gives a negative count).
    public static func clampedPage(_ page: Int, pageCount: Int) -> Int {
        let last = pageCount > 0 ? pageCount - 1 : 0
        return min(max(0, page), last)
    }

    /// Deletes the files of the comic with this id from the shelf folder, the imported PDF before the record (bug 10).
    /// When the PDF cannot be deleted this throws before the record goes, so the comic stays listed and Remove can be
    /// tried again; deleting the record first would leave a PDF that nothing lists, opens or removes. A file that is
    /// already gone counts as deleted, so a retry, or a draft that never had a PDF, succeeds. `remove` deletes one
    /// file; tests pass their own.
    public static func removeFiles(
        of id: UUID, in folder: URL, remove: (URL) throws -> Void = ComicFileRules.removeIfPresent
    ) throws {
        let pdfs = folder.appendingPathComponent(pdfFolderName, isDirectory: true)
        try remove(pdfs.appendingPathComponent(pdfName(for: id)))
        try remove(folder.appendingPathComponent(documentName(for: id)))
    }

    /// Deletes the file at `url`; a file that is not there is not an error.
    public static func removeIfPresent(_ url: URL) throws {
        do {
            try FileManager.default.removeItem(at: url)
        } catch let error as CocoaError where error.code == .fileNoSuchFile {
            return
        }
    }

    /// The shelf order: the most recently saved first; items saved at the same moment keep one order, by id.
    public static func newestFirst<Item>(_ items: [Item], updatedAt: (Item) -> Date, id: (Item) -> UUID) -> [Item] {
        items.sorted { first, second in
            let firstDate = updatedAt(first), secondDate = updatedAt(second)
            if firstDate != secondDate { return firstDate > secondDate }
            return id(first).uuidString < id(second).uuidString
        }
    }

    /// The shelf once the first read from disk finishes, which runs off the main actor while the person may already
    /// save or remove something: what was read, without the items removed meanwhile, with the items saved meanwhile
    /// replacing what was read for them, newest first.
    public static func shelfAfterLoad<Item>(
        read: [Item], savedMeanwhile: [Item], removedMeanwhile: Set<UUID>,
        updatedAt: (Item) -> Date, id: (Item) -> UUID
    ) -> [Item] {
        let saved = Set(savedMeanwhile.map(id))
        let kept = read.filter { !removedMeanwhile.contains(id($0)) && !saved.contains(id($0)) }
        let fresh = savedMeanwhile.filter { !removedMeanwhile.contains(id($0)) }
        return newestFirst(kept + fresh, updatedAt: updatedAt, id: id)
    }

    /// A file name for exporting a comic with this title: characters that file systems refuse or that break a name
    /// (`/ \ : * ? " < > |`, control characters and line breaks) become spaces, leading and trailing spaces and dots
    /// go, and the name stays under 200 bytes of UTF-8 without splitting a character. Invisible joiners stay, so an
    /// emoji sequence keeps its shape. A title that leaves nothing gives `untitledExportName`.
    public static func exportFilename(forTitle title: String) -> String {
        let refused = CharacterSet(charactersIn: "/\\:*?\"<>|")
            .union(CharacterSet(charactersIn: Unicode.Scalar(UInt8(0x00))...Unicode.Scalar(UInt8(0x1F))))
            .union(CharacterSet(charactersIn: Unicode.Scalar(UInt8(0x7F))...Unicode.Scalar(UInt8(0x9F))))
            .union(.newlines)
        let edges = CharacterSet.whitespacesAndNewlines.union(CharacterSet(charactersIn: "."))
        let spaced = title.components(separatedBy: refused).joined(separator: " ")
        var name = ""
        for character in spaced.trimmingCharacters(in: edges) {
            guard name.utf8.count + String(character).utf8.count < 200 else { break }
            name.append(character)
        }
        // Shortening can end the name on a space or a dot again.
        name = name.trimmingCharacters(in: edges)
        return name.isEmpty ? untitledExportName : name
    }
}
