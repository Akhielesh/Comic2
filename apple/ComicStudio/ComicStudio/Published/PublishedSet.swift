#if canImport(ComicKit)
import ComicKit
#endif
import Foundation

/// What a DreamStream link opens when there is no comic to read at it: the page of a series or a collection, or of a
/// comic that is not out yet. It travels where a failure would, because every caller that wants a comic has none; it is
/// a certain answer (`PublishedComicError.outcome(of:)`), so nobody asks again.
enum PublishedInstead: Error, Equatable, Sendable {
    case set(PublishedSet)
    case comingSoon(PublishedTeaser)

    /// Nil when the answer holds a comic, or nothing this app can read. The checks are those of `PublishedBook`: the
    /// answer is for this link, its rating is one the app may show, and only files of this publication are used.
    init?(_ data: Data, for link: PublishedComicLink) throws {
        // Every comic comes through here, and only a set or a teaser has one of these fields.
        guard [#""teaser""#, #""series""#].contains(where: { data.range(of: Data($0.utf8)) != nil }),
              let answer = try? JSONDecoder().decode(SetAnswer.self, from: data) else { return nil }
        let isTeaser = answer.teaser?.value == true
        guard isTeaser || answer.isSet else { return nil }
        let preview = try PublishedComicPreview(data: data, for: link)
        let publication = answer.publication
        guard !(link.isEmbed && publication.allowEmbed?.value == false),
              publication.rating == nil || preview.rating != nil else { throw PublishedComicError.inactive }
        if isTeaser {
            guard let teaser = PublishedTeaser(answer, preview: preview, link: link) else {
                throw PublishedComicError.unavailable
            }
            self = .comingSoon(teaser)
        } else {
            guard let set = PublishedSet(answer, preview: preview, link: link) else {
                throw PublishedComicError.unavailable
            }
            self = .set(set)
        }
    }
}

/// A comic before its time: its card and when it comes out. Nothing from inside it is in the answer.
struct PublishedTeaser: Equatable, Sendable {
    let slug: String
    let title: String
    let about: String?
    let rating: String?
    let cover: URL?
    let isLandscape: Bool
    let releaseAt: Date
    /// Which issue it is, where it is one.
    let series: PublishedSeriesPointer?
    /// It opens from its link alone, or inside another page: nothing of it is kept on the device.
    let leavesNoTrace: Bool

    fileprivate init?(_ answer: SetAnswer, preview: PublishedComicPreview, link: PublishedComicLink) {
        let card = answer.publication.card
        guard let releaseAt = SetAnswer.day(answer.publication.releaseAt) ?? SetAnswer.day(card.releaseAt) else { return nil }
        slug = link.slug
        title = SetAnswer.line(preview.title, most: 200) ?? "Untitled comic"
        about = SetAnswer.paragraphs(preview.synopsis)
        rating = preview.rating
        cover = SetCover.card(card.coverUrl?.value)?.url
        isLandscape = SetAnswer.isLandscape(card.aspect?.value)
        self.releaseAt = releaseAt
        series = answer.issueOf?.value
        leavesNoTrace = link.isEmbed || answer.publication.visibility != "public"
    }
}

/// The page of a series or a collection: its words, its cover, and its issues or stories.
struct PublishedSet: Equatable, Sendable {
    let slug: String
    let isCollection: Bool
    let title: String
    let about: String?
    let rating: String?
    let cover: URL?
    let isLandscape: Bool
    /// In their order, also the ones that are still to come, and never more than the web lets a set have.
    let issues: [SetIssue]
    /// Whether the page names the issues that are still to come.
    let showsUpcoming: Bool
    /// A collection's own line, such as "Spring 2027 · No. 3".
    let issueLine: String?
    /// What the editor wrote, and the words over it.
    let note: Note?
    /// It opens from its link alone, or inside another page: nothing of it is kept on the device.
    let leavesNoTrace: Bool

    struct Note: Equatable, Sendable {
        let heading: String
        let text: String
    }

    fileprivate init?(_ answer: SetAnswer, preview: PublishedComicPreview, link: PublishedComicLink) {
        guard let doc = answer.doc?.value, let list = doc.series?.value else { return nil }
        slug = link.slug
        isCollection = list.kind == "collection"
        title = SetAnswer.line(doc.brief?.value?.title?.value, most: 200)
            ?? SetAnswer.line(preview.title, most: 200) ?? (list.kind == "collection" ? "Untitled collection" : "Untitled series")
        about = SetAnswer.paragraphs(doc.brief?.value?.logline?.value)
        rating = preview.rating
        leavesNoTrace = link.isEmbed || answer.publication.visibility != "public"

        // The folder is this publication's own: the one its cover is in, on the card too.
        let urls = answer.urls ?? [:]
        let picture = doc.cover?.value?.render?.value?.asset?.value
        let own = SetCover(picture?.path, in: urls)
        let key = own?.key ?? SetCover.card(answer.publication.card.coverUrl?.value)?.key
        cover = own?.url
        isLandscape = picture?.isLandscape ?? SetAnswer.isLandscape(doc.format?.value?.pageAspect?.value)
        var folder = key
        var seen: Set<String> = []
        issues = list.members.compactMap(\.value).filter { seen.insert($0.slug).inserted }.prefix(100).map { member in
            var cover = SetCover(member.cover?.value?.path, in: urls)
            if let found = cover, let folder, found.key != folder { cover = nil }
            folder = folder ?? cover?.key
            return SetIssue(slug: member.slug, number: member.number,
                            title: member.title ?? "\(list.kind == "collection" ? "Story" : "Issue") \(member.number)",
                            pages: member.pages, rating: member.rating, cover: cover?.url,
                            isLandscape: member.cover?.value?.isLandscape ?? SetAnswer.isLandscape(member.aspect),
                            arrives: member.arrives, isUndated: member.isUndated)
        }.sorted { $0.number < $1.number }
        showsUpcoming = list.showUpcoming?.value != false

        let front = isCollection ? list.front?.value : nil
        issueLine = SetAnswer.line(front?.issueLine?.value, most: 60)
        note = SetAnswer.paragraphs(front?.note?.value).map {
            // The web's rule: a wrapper it does not know is a magazine.
            let isMagazine = !["anthology", "treasury", "zine"].contains(front?.wrapper?.value ?? "")
            return Note(heading: isMagazine ? "From the editor" : "A note", text: $0)
        }
    }
}

/// A set's cover, or an issue's copy of its own, which only a set's folder has (`pub/<key>/m/…`).
private struct SetCover {
    let url: URL
    let key: Substring

    private static let storage = ComicCatalogAPI.origin.absoluteString + "/storage/v1/object/public/comic-assets/"
    private static let shape = #"^pub/[A-Za-z0-9]{22}/(?:m/)?[A-Za-z0-9_-]+\.(?:webp|png|jpg|jpeg)\z"#

    /// The answer has to name the picture's public address itself.
    init?(_ path: String?, in urls: [String: String]) {
        guard let path, urls[path] == Self.storage + path else { return nil }
        self.init(path: path)
    }

    /// The card has the whole address.
    static func card(_ address: String?) -> SetCover? {
        guard let address, address.hasPrefix(storage) else { return nil }
        return SetCover(path: String(address.dropFirst(storage.count)))
    }

    private init?(path: String) {
        guard path.range(of: Self.shape, options: .regularExpression) != nil,
              let url = URL(string: Self.storage + path) else { return nil }
        self.url = url
        key = path.split(separator: "/")[1]
    }
}

/// The answer as far as a set or a teaser goes. A field of the wrong type counts as missing; the shapes and the limits
/// are the web's (shared/comic/release/set.ts, schedule.ts and api-proxy/src/publicComic.ts).
private struct SetAnswer: Decodable {
    struct Loose<T: Decodable>: Decodable {
        let value: T?
        init(from decoder: Decoder) { value = try? T(from: decoder) }
    }

    struct Publication: Decodable {
        struct Card: Decodable {
            let coverUrl, aspect: Loose<String>?
            let releaseAt: Loose<Double>?
        }
        let visibility: String
        let rating: Loose<String>?
        let allowEmbed: Loose<Bool>?
        let releaseAt: Loose<Double>?
        let card: Card
    }

    struct Doc: Decodable {
        struct Brief: Decodable { let title, logline: Loose<String>? }
        struct Format: Decodable { let pageAspect: Loose<String>? }
        struct Cover: Decodable {
            struct Render: Decodable { let asset: Loose<Picture>? }
            let render: Loose<Render>?
        }
        struct Anything: Decodable { init(from decoder: Decoder) {} }
        let pages: Loose<[Anything]>?
        let brief: Loose<Brief>?
        let format: Loose<Format>?
        let cover: Loose<Cover>?
        let series: Loose<Members>?
    }

    struct Picture: Decodable {
        let path: String
        let w, h: Loose<Double>?

        /// Nil when the answer does not give its size.
        var isLandscape: Bool? {
            guard let width = w?.value, let height = h?.value, width > 0, height > 0 else { return nil }
            return width > height
        }
    }

    struct Members: Decodable {
        struct Front: Decodable { let wrapper, issueLine, note: Loose<String>? }
        let kind: String
        let members: [Loose<Member>]
        let front: Loose<Front>?
        let showUpcoming: Loose<Bool>?
    }

    struct Member: Decodable {
        let slug: String
        let number: Int
        let title: String?
        let pages: Int?
        let rating: String?
        let aspect: String?
        let cover: Loose<Picture>?
        let arrives: Date?
        /// It has a time to come, and no day this app can read in it.
        let isUndated: Bool

        private enum CodingKeys: String, CodingKey { case slug, n, title, pageCount, rating, aspect, cover, releaseAt }

        /// One without a link of its own, or with a rating the app does not know, is left out.
        init(from decoder: Decoder) throws {
            let fields = try decoder.container(keyedBy: CodingKeys.self)
            slug = try fields.decode(String.self, forKey: .slug)
            number = try fields.decode(Int.self, forKey: .n)
            rating = try fields.decodeIfPresent(String.self, forKey: .rating)
            guard LibraryComic.isSlug(slug), (1...100).contains(number),
                  rating.map(LibraryComic.ratings.contains) != false else { throw PublishedComicError.unavailable }
            title = SetAnswer.line(try? fields.decode(String.self, forKey: .title), most: 200)
            pages = try? fields.decode(Int.self, forKey: .pageCount)
            aspect = try? fields.decode(String.self, forKey: .aspect)
            cover = try? fields.decode(Loose<Picture>.self, forKey: .cover)
            let release = try? fields.decode(Loose<Double>.self, forKey: .releaseAt)
            arrives = SetAnswer.day(release)
            isUndated = arrives == nil && (try? fields.decodeNil(forKey: .releaseAt)) == false
                && release?.value.map { $0 > SetAnswer.days.upperBound } ?? true
        }
    }

    let publication: Publication
    let teaser: Loose<Bool>?
    let issueOf: Loose<PublishedSeriesPointer>?
    let doc: Loose<Doc>?
    let urls: [String: String]?

    /// A set has a list of its own and not one page.
    var isSet: Bool {
        guard let doc = doc?.value, let kind = doc.series?.value?.kind else { return false }
        return ["series", "collection"].contains(kind) && doc.pages?.value?.isEmpty != false
    }

    /// An author's words as one line; nil when there are none.
    static func line(_ text: String?, most limit: Int) -> String? {
        let line = (text ?? "").split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(limit)
        return line.isEmpty ? nil : String(line)
    }

    /// Their words with the lines they made, and never more than one empty line between two.
    static func paragraphs(_ text: String?) -> String? {
        var lines: [String] = []
        for line in (text ?? "").prefix(600).split(omittingEmptySubsequences: false, whereSeparator: \.isNewline) {
            let line = Self.line(String(line), most: 600) ?? ""
            if !line.isEmpty || lines.last?.isEmpty == false { lines.append(line) }
        }
        if lines.last?.isEmpty == true { lines.removeLast() }
        return lines.isEmpty ? nil : lines.joined(separator: "\n")
    }

    /// The years a release can be in, in milliseconds since 1970.
    static let days = 1_577_836_800_000.0...4_102_444_800_000.0

    static func day(_ milliseconds: Loose<Double>?) -> Date? {
        guard let value = milliseconds?.value, days.contains(value) else { return nil }
        return Date(timeIntervalSince1970: value / 1_000)
    }

    /// "3:2" is wider than it is high.
    static func isLandscape(_ aspect: String?) -> Bool {
        let sides = (aspect ?? "").split(separator: ":").compactMap { Double($0) }
        return sides.count == 2 && sides[0] > sides[1]
    }
}
