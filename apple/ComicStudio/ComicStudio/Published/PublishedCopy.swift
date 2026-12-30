#if canImport(ComicKit)
import ComicKit
#endif
import Foundation

/// The server's answer about a published comic: the book to read, or why there is none, and what becomes of the copy
/// kept on this device.
struct PublishedAnswer: Sendable {
    let book: Result<PublishedBook, any Error>
    let verdict: OfflineVerdict
    /// The comic as it may be kept; nil when it is not in the Library.
    let copy: OfflineSnapshot?

    /// What the link opens when that is no comic.
    var instead: PublishedInstead? {
        if case .failure(let error) = book { return error as? PublishedInstead }
        return nil
    }

    /// Nobody answered.
    init(failure: any Error) {
        book = .failure(failure)
        verdict = .unknown
        copy = nil
    }

    init(_ data: Data, verdict: OfflineVerdict, for link: PublishedComicLink,
         validate: () throws -> Void = {}) {
        self.verdict = verdict
        do {
            try validate()
            // A series, a collection or a comic that is not out yet is no book, and none of them is ever kept.
            if let instead = try PublishedInstead(data, for: link) { throw instead }
            let book = try PublishedBook(data: data, for: link)
            self.book = .success(book)
            copy = verdict == .listed && !link.isEmbed ? PublishedCopy.make(of: book, from: data, for: link) : nil
        } catch {
            book = .failure(error)
            copy = nil
        }
    }
}

/// What is written down of a published comic: the answer as it came, without the pages the studio withheld.
enum PublishedCopy {
    static func make(of book: PublishedBook, from data: Data, for link: PublishedComicLink) -> OfflineSnapshot? {
        guard let kept = withoutWithheldPages(data),
              // Read back, so what is kept is a book that opens, and only its own files belong to it.
              let copy = kept == data ? book : try? PublishedBook(data: kept, for: link) else { return nil }
        return OfflineSnapshot(slug: link.slug, title: book.preview.title, rating: book.preview.rating, data: kept,
                               pictures: copy.pictures, pages: copy.pagePictures, recordings: copy.recordedLines,
                               lettersOnline: copy.needsWebRenderer)
    }

    /// A withheld page keeps its place in the book and nothing else: no words, no recordings, no address. nil when the
    /// answer cannot be read, which then is not kept.
    static func withoutWithheldPages(_ data: Data) -> Data? {
        guard data.range(of: Data(#""withheld""#.utf8)) != nil else { return data }
        guard var answer = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              var doc = answer["doc"] as? [String: Any] else { return nil }
        var paths: Set<String> = []
        var lines: Set<String> = []
        // A page that is shown can have a picture that a withheld one has as well. What was withheld itself goes, whoever
        // names it.
        var shown: Set<String> = []
        var drawings: Set<String> = []

        let cover = doc["cover"] as? [String: Any]
        let isCoverWithheld = cover.map(isWithheld) ?? false
        if let cover, isCoverWithheld {
            collect(from: cover, paths: &paths, lines: &lines)
            collect(from: cover["render"] ?? [], paths: &drawings, lines: &lines)
            lines.formUnion(["title", "tagline"])
            var blank: [String: Any] = ["render": ["withheld": "safety"]]
            // The book's name, which its card shows as well.
            blank["title"] = cover["title"]
            doc["cover"] = blank
        }
        doc["pages"] = (doc["pages"] as? [[String: Any]])?.map { page -> [String: Any] in
            guard isWithheld(page) else {
                var its: Set<String> = []
                collect(from: page, paths: &shown, lines: &its)
                return page
            }
            collect(from: page, paths: &paths, lines: &lines)
            collect(from: page["render"] ?? [], paths: &drawings, lines: &lines)
            var blank: [String: Any] = ["render": ["withheld": "safety"]]
            for key in ["id", "n"] { blank[key] = page[key] }
            return blank
        }
        doc["i18n"] = editions(of: doc["i18n"]) { edition in
            var edition = edition
            edition["lines"] = (edition["lines"] as? [String: Any])?.filter { !lines.contains($0.key) }
            if isCoverWithheld {
                edition["cover"] = (edition["cover"] as? [String: Any])?.filter { $0.key == "title" }
            }
            return edition
        }
        doc["castAudio"] = editions(of: doc["castAudio"]) { edition in
            edition.filter { line, clip in
                guard lines.contains(line) else { return true }
                if let path = (clip as? [String: Any])?["path"] as? String { paths.insert(path) }
                return false
            }
        }
        answer["doc"] = doc
        paths.subtract(shown.subtracting(drawings))
        answer["urls"] = (answer["urls"] as? [String: Any])?.filter { !paths.contains($0.key) }
        return try? JSONSerialization.data(withJSONObject: answer, options: [.sortedKeys])
    }

    private static func isWithheld(_ page: [String: Any]) -> Bool {
        (page["render"] as? [String: Any])?["withheld"] as? String == "safety"
    }

    /// The addresses and the names of the lines anywhere inside a withheld page.
    private static func collect(from value: Any, paths: inout Set<String>, lines: inout Set<String>) {
        if let list = value as? [Any] {
            for item in list { collect(from: item, paths: &paths, lines: &lines) }
        } else if let fields = value as? [String: Any] {
            if let path = fields["path"] as? String { paths.insert(path) }
            for line in fields["lines"] as? [[String: Any]] ?? [] {
                if let id = line["id"] as? String { lines.insert(id) }
            }
            for item in fields.values { collect(from: item, paths: &paths, lines: &lines) }
        }
    }

    private static func editions(of value: Any?, change: ([String: Any]) -> [String: Any]) -> Any? {
        guard var translations = value as? [String: Any],
              let editions = translations["editions"] as? [String: [String: Any]] else { return value }
        translations["editions"] = editions.mapValues(change)
        return translations
    }
}
