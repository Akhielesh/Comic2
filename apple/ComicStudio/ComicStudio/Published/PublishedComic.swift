#if canImport(ComicKit)
import ComicKit
#endif
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The production share route from publicComicRoute.ts, with its page and edition parameters.
struct PublishedComicLink: Equatable, Sendable {
    let url: URL
    let endpoint: URL
    let slug: String
    let language: String?
    let page: Int?
    let isEmbed: Bool

    init?(_ input: String) {
        let raw = input.trimmingCharacters(in: .whitespacesAndNewlines)
        let hosts = ["comics.dreamstreamstudio.ai", "comic.dreamstreamstudio.ai",
                     "dreamstreamstudio.ai", "www.dreamstreamstudio.ai"]
        guard raw.utf8.count <= 600,
              var parts = URLComponents(string: raw),
              parts.scheme?.lowercased() == "https",
              let host = parts.host?.lowercased(), hosts.contains(host),
              parts.user == nil, parts.password == nil, parts.port == nil || parts.port == 443,
              parts.percentEncodedPath.range(
                of: #"^/c/[A-Za-z0-9]{17}(?:/[a-z0-9-]{1,80})?/?$"#,
                options: .regularExpression
              ) != nil else { return nil }

        slug = String(parts.percentEncodedPath.dropFirst(3).prefix(17))
        isEmbed = parts.percentEncodedPath.split(separator: "/").last == "embed"
        let parameters = parts.queryItems ?? []
        let requestedLanguage = parameters.first { $0.name == "lang" }?.value
        language = requestedLanguage.flatMap {
            $0.range(of: #"^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3}$"#, options: .regularExpression) != nil ? $0 : nil
        }
        var readerParameters: [URLQueryItem] = []
        if let rawPage = parameters.first(where: { $0.name == "p" })?.value?.trimmingCharacters(in: .whitespaces),
           rawPage.range(of: #"^[0-9]{1,4}$"#, options: .regularExpression) != nil,
           let value = Int(rawPage) {
            page = min(value, 500)
            readerParameters.append(URLQueryItem(name: "p", value: String(min(value, 500))))
        } else {
            page = nil
        }
        if let language {
            readerParameters.append(URLQueryItem(name: "lang", value: language))
        }

        parts.scheme = "https"
        parts.host = hosts[0]
        parts.port = nil
        parts.fragment = nil
        parts.queryItems = readerParameters.isEmpty ? nil : readerParameters
        guard let readerURL = parts.url else { return nil }
        url = readerURL
        parts.path = "/api/comic/public/s/\(slug)"
        parts.queryItems = nil
        guard let apiURL = parts.url else { return nil }
        endpoint = apiURL
    }
}

extension PublishedComicLink {
    /// What pasted text puts in the link's field: the first comic link among its words, as a message or a note may have
    /// one, else the text itself, for the form to say what is wrong with it.
    static func field(pasting text: String) -> String {
        let words = text.prefix(4000).split(whereSeparator: \.isWhitespace)
        let around = CharacterSet(charactersIn: "<>()[]{}\"'“”‘’«».,;:!?")
        let link = words.lazy.map { $0.trimmingCharacters(in: around) }.first { PublishedComicLink($0) != nil }
        return link ?? String(words.joined(separator: " ").prefix(600))
    }
}

struct PublishedComicPreview: Equatable, Sendable {
    let title: String
    let synopsis: String
    let pageCount: Int
    let rating: String?

    init(data: Data, for link: PublishedComicLink) throws {
        guard let envelope = try? JSONDecoder().decode(CardEnvelope.self, from: data) else { throw PublishedComicError.unavailable }
        try self.init(publication: envelope.publication, for: link)
    }

    fileprivate init(publication: Publication, for link: PublishedComicLink) throws {
        guard publication.slug == link.slug, ["public", "unlisted"].contains(publication.visibility),
              publication.card.v == 1, (0...500).contains(publication.card.pageCount) else {
            throw PublishedComicError.unavailable
        }
        let language = matchEdition(link.language, in: publication.languages) ?? publication.defaultLang
        let edition = language.flatMap { publication.card.i18n?[$0] }
        title = edition.flatMap { $0.title.isEmpty ? nil : $0.title } ?? publication.card.title
        synopsis = edition.flatMap { $0.description.isEmpty ? nil : $0.description } ?? publication.card.description
        pageCount = publication.card.pageCount
        rating = publication.rating.flatMap { ["G", "PG", "PG-13"].contains($0) ? $0 : nil }
    }

    fileprivate init(own comic: OwnComicManifest.Comic) {
        title = comic.title
        synopsis = comic.description
        pageCount = comic.pageCount
        rating = nil
    }
}

private struct CardEnvelope: Decodable {
    let publication: Publication
}

private struct Publication: Decodable {
    struct Card: Decodable {
        struct Edition: Decodable {
            let title, description: String
        }
        let v: Int
        let title, description: String
        let pageCount: Int
        /// Present only when the author shows a byline.
        let creator: String?
        let aspect: String?
        let i18n: [String: Edition]?
    }
    let slug, visibility: String
    let languages: [String]
    let defaultLang, rating: String?
    let startPage: Int?
    let allowEmbed: Bool?
    let card: Card
}

/// Region variants share an edition. Keep distinct writing systems separate as languages.ts does.
private func matchEdition(_ requested: String?, in available: [String]) -> String? {
    EditionTag.match(requested, in: available)
}

enum PublishedComicError: LocalizedError, Equatable {
    case inactive, denied, rateLimited, temporarilyUnavailable, unavailable

    var errorDescription: String? {
        switch self {
        case .inactive: return "This comic isn’t available any more."
        case .denied: return "The app can’t open this comic for you. Try it in your browser."
        case .rateLimited: return "DreamStream is busy right now. Try again in a minute."
        case .temporarilyUnavailable: return "This is taking longer than usual. Try again in a moment."
        case .unavailable: return "The app can’t show this comic. Try it in your browser."
        }
    }
}

extension PublishedComicError {
    /// What a failure to load a comic means for its reader.
    init(loading error: Error) {
        if let known = error as? PublishedComicError {
            self = known
            return
        }
        switch (error as? URLError)?.code {
        case .notConnectedToInternet?, .timedOut?, .networkConnectionLost?, .cannotConnectToHost?, .cannotFindHost?,
             .dnsLookupFailed?, .dataNotAllowed?, .internationalRoamingOff?:
            self = .temporarilyUnavailable
        default:
            self = .unavailable
        }
    }

    /// The comic is gone, or closed to this reader, so what was read of it does not stay open.
    var closesComic: Bool { self == .inactive || self == .denied }

    /// A waking studio is asked again quietly, like a dropped connection. Any other answer stands, a busy one's too:
    /// it counts by the minute, longer than the quiet tries last, so the person is told at once.
    static func outcome(of error: Error) -> RequestOutcome {
        switch error as? PublishedComicError {
        case .temporarilyUnavailable?: return .transient(retryAfter: nil)
        case .inactive?, .denied?, .rateLimited?, .unavailable?: return .definite(status: nil, code: nil)
        case nil: return RequestOutcome.classify(error)
        }
    }
}

struct PublishedComicClient {
    static func request(for link: PublishedComicLink) -> URLRequest {
        var request = URLRequest(url: link.endpoint, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpShouldHandleCookies = false
        return request
    }

    static func load(_ link: PublishedComicLink) async throws -> PublishedComicPreview {
        try PublishedComicPreview(data: await fetch(link), for: link)
    }

    static func loadBook(_ link: PublishedComicLink) async throws -> PublishedBook {
        try PublishedBook(data: await fetch(link), for: link)
    }

    /// The comic as `loadBook` gives it, and what the answer means for a copy kept on this device.
    static func answer(_ link: PublishedComicLink) async -> PublishedAnswer {
        do {
            let (data, http) = try await send(request(for: link))
            return answer(data, response: http, for: link)
        } catch {
            return PublishedAnswer(failure: error)
        }
    }

    static func answer(_ data: Data, response: HTTPURLResponse, for link: PublishedComicLink) -> PublishedAnswer {
        let verdict = OfflineVerdict(status: response.statusCode, isJSON: response.mimeType == "application/json",
                                     isSameAddress: response.url == link.endpoint, body: data)
        return PublishedAnswer(data, verdict: verdict, for: link) { try validate(response, for: link) }
    }

    /// How large a published picture or recording is, when the storage says so.
    static func size(of url: URL) async -> Int? {
        guard PublicAsset.artwork.accepts(url) || PublicAsset.audio.accepts(url) else { return nil }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10)
        request.httpMethod = "HEAD"
        request.httpShouldHandleCookies = false
        guard let (_, response) = try? await URLSessionTransport.shared.send(request) else { return nil }
        return size(in: response, at: url)
    }

    static func size(in response: HTTPURLResponse, at url: URL) -> Int? {
        guard response.url == url, response.statusCode == 200,
              response.value(forHTTPHeaderField: "Content-Encoding") == nil,
              let length = response.value(forHTTPHeaderField: "Content-Length").flatMap({ Int($0) }), length > 0 else {
            return nil
        }
        return length
    }

    private final class NoRedirects: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
            completionHandler(nil)
        }
    }

    private static func anonymousSession() -> URLSession {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil
        configuration.httpCookieStorage = nil
        configuration.urlCredentialStorage = nil
        return URLSession(configuration: configuration, delegate: NoRedirects(), delegateQueue: nil)
    }

    private static func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let session = anonymousSession()
        defer { session.finishTasksAndInvalidate() }
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw PublishedComicError.unavailable }
        return (data, http)
    }

    private static func fetch(_ link: PublishedComicLink) async throws -> Data {
        let (data, http) = try await send(request(for: link))
        try validate(http, for: link)
        return data
    }

    /// `isAhead` for a page that is not shown yet: it goes behind everything else, and never over a connection that costs
    /// by the byte, not even when the device has changed to one a moment ago.
    static func artworkData(at url: URL, isAhead: Bool = false) async throws -> Data {
        guard PublicAsset.artwork.accepts(url) else { throw PublishedComicError.unavailable }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        request.httpShouldHandleCookies = false
        if isAhead {
            request.networkServiceType = .background
            request.allowsCellularAccess = false
            #if !canImport(FoundationNetworking)
            request.allowsExpensiveNetworkAccess = false
            request.allowsConstrainedNetworkAccess = false
            #endif
        }
        let (data, response) = try await send(request)
        guard response.url == url, response.statusCode == 200,
              ["image/webp", "image/png", "image/jpeg", "application/octet-stream"].contains(response.mimeType) else {
            throw PublishedComicError.unavailable
        }
        return data
    }

    static func audioData(at url: URL) async throws -> Data {
        guard PublicAsset.audio.accepts(url) else { throw PublishedComicError.unavailable }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        request.httpShouldHandleCookies = false
        let session = anonymousSession()
        defer { session.finishTasksAndInvalidate() }
        let (file, response) = try await session.download(for: request)
        defer { try? FileManager.default.removeItem(at: file) }
        guard let http = response as? HTTPURLResponse, http.url == url, http.statusCode == 200,
              ["audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave", "application/octet-stream"].contains(http.mimeType),
              let size = try file.resourceValues(forKeys: [.fileSizeKey]).fileSize,
              (12...128 * 1024 * 1024).contains(size) else { throw PublishedComicError.unavailable }
        let data = try Data(contentsOf: file, options: .mappedIfSafe)
        guard data.starts(with: "RIFF".utf8), data.dropFirst(8).starts(with: "WAVE".utf8) else {
            throw PublishedComicError.unavailable
        }
        return data
    }

    static func decode(_ data: Data, response: HTTPURLResponse, for link: PublishedComicLink) throws -> PublishedComicPreview {
        try validate(response, for: link)
        return try PublishedComicPreview(data: data, for: link)
    }

    private static func validate(_ response: HTTPURLResponse, for link: PublishedComicLink) throws {
        switch response.statusCode {
        case 401, 403: throw PublishedComicError.denied
        case 404, 410: throw PublishedComicError.inactive
        case 408, 500...599: throw PublishedComicError.temporarilyUnavailable
        case 429: throw PublishedComicError.rateLimited
        case 200:
            guard response.url == link.endpoint, response.mimeType == "application/json" else {
                throw PublishedComicError.unavailable
            }
            return
        default: throw PublishedComicError.unavailable
        }
    }
}

private enum PublicAsset: String {
    case artwork = #"^pub/[A-Za-z0-9]{22}/[A-Za-z0-9_-]+\.(?:webp|png|jpg|jpeg)\z"#
    case audio = #"^pub/[A-Za-z0-9]{22}/audio-[a-f0-9]{12}\.wav\z"#

    static let storage = ComicCatalogAPI.origin.absoluteString + "/storage/v1/object/public/comic-assets/"
    func accepts(_ url: URL) -> Bool {
        let raw = url.absoluteString
        guard raw.hasPrefix(Self.storage) else { return false }
        let path = String(raw.dropFirst(Self.storage.count))
        return path.range(of: rawValue, options: .regularExpression) != nil
    }
}

struct PublishedNarrationLine: Equatable, Sendable {
    let text: String
    let language: String
    let clipURL: URL?
    /// The line's name in the document, the same in every edition.
    var key: String?
    var kind = NarrationLineKind.caption
    var speaker: String?
    /// The speaker as the comic names them.
    var name: SpeakerName?
    /// Its panel on the artwork, when the page's panels are measured.
    var place: NarrationPlace?
}

struct PublishedTranscriptRun: Equatable, Sendable {
    let text: String
    let language: String

    fileprivate init(_ text: String, _ language: String) {
        self.text = text
        self.language = language
    }

    fileprivate static func join(_ groups: [[Self]], separator: String) -> [Self] {
        var result: [Self] = []
        for group in groups where !group.isEmpty {
            if !result.isEmpty { result.append(Self(separator, "en")) }
            result.append(contentsOf: group)
        }
        return result
    }
}

struct PublishedBookPage: Identifiable, Equatable, Sendable {
    let id: String
    /// The page's own number; 0 for the cover, the recap and the cast's page, which have none.
    let number: Int
    let imageURL: URL?
    /// The words as VoiceOver reads them, on the page.
    let transcriptRuns: [PublishedTranscriptRun]
    /// The same words as the transcript sets them.
    let script: PageTranscript
    let narrationLines: [PublishedNarrationLine]
    /// Where the panels are on the page's drawing, in reading order; empty while they have not been measured.
    let panels: [NarrationPlace]
    var transcript: String { transcriptRuns.map(\.text).joined() }
    let isWithheld: Bool
    /// Only the web's layout can put this page together. The others of the book do not mind.
    let needsWebRenderer: Bool
    /// The letters that lie over the art, which the app draws itself; nil where the art has all there is.
    var letters: LetterSource?
    /// The whole page, where the app draws it from its frames or the book's page design.
    var sheet: PageSheet?
    /// The same places as `panels`, by the panels' names.
    var panelNames: [String: NarrationPlace] = [:]
    /// Its panels are frames: they are places on the page, not on a drawing.
    var isFramed = false
    /// The picture's smaller copies, for a first look and for few bytes; nil where the publication has none.
    var smallImageURL: URL?
    var mediumImageURL: URL?
    /// The chapter that starts on this page, as the transcript names it; nil on every other page.
    var chapter: String?

    var isRecap: Bool { id == RecapPage.id }
    var isCast: Bool { id == CastPage.id }
    /// What tells the pages of a book apart: the number, and a place of its own for the recap and for the cast's page. It
    /// is for the screen alone. Everything that is kept, sent or said goes by the number.
    var place: Int { isRecap ? RecapPage.place : isCast ? CastPage.place : number }

    /// Every picture the app may show for it.
    var files: [URL] {
        isWithheld ? [] : sheet?.pictures.map(\.url) ?? [imageURL].compactMap { $0 }
    }
}

/// Where an issue stands in its series, and the slug of the series' own page: `issueOf` in a published answer, with the
/// web's rules for it (readPublicPointer in shared/comic/release/set.ts).
struct PublishedSeriesPointer: Decodable, Equatable, Sendable {
    let slug: String
    let title: String
    /// The issue's number.
    let n: Int
    /// How many issues the series has, never fewer than `n`.
    let count: Int

    private enum CodingKeys: String, CodingKey { case slug, title, n, count }

    init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: CodingKeys.self)
        let numbers = 1...100
        slug = try fields.decode(String.self, forKey: .slug)
        n = try fields.decode(Int.self, forKey: .n)
        guard numbers.contains(n), slug.range(of: #"^[A-Za-z0-9]{17}\z"#, options: .regularExpression) != nil else {
            throw PublishedComicError.unavailable
        }
        title = oneLine(try? fields.decode(String.self, forKey: .title), most: 120) ?? "Series"
        let known = (try? fields.decode(Int.self, forKey: .count)).flatMap { numbers.contains($0) ? $0 : nil }
        count = max(known ?? n, n)
    }
}

/// An author's words as one line, no longer than the web keeps them; nil when there are none.
private func oneLine(_ text: String?, most limit: Int) -> String? {
    let line = (text ?? "").split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(limit)
    return line.isEmpty ? nil : String(line)
}

/// The public reader consumes only the frozen response, without any account credentials or project ID. The person's own
/// comic comes in the same shape and is read the same way, without a link that leads to it.
struct PublishedBook: Sendable {
    /// Nil for the person's own comic.
    private var link: PublishedComicLink?
    private let publication: Publication
    private let doc: Snapshot
    /// The pictures the comic shows, by their names in the document, each checked.
    private let artwork: [String: Artwork]
    private let recordings: [String: [String: URL]]
    /// The answer as it came, for a comic whose letters or pages the app draws.
    private let letterBook: LetterBook?
    /// The pictures of each page that has any, in reading order and in whatever edition. The cover, the recap and the page
    /// about the cast have no number and are not among them.
    private(set) var pagePictures: [[URL]] = []
    private(set) var preview: PublishedComicPreview
    let languages: [String]
    let defaultLanguage: String
    private(set) var selectedLanguage: String
    /// What the server says of the person's own comic; nil for a published one.
    let own: OwnComicManifest.Comic?
    var isUnlisted: Bool { publication.visibility == "unlisted" }
    var isRightToLeft: Bool { doc.format?.readingDirection == "rtl" }
    /// The creator's page turn as the document stores it. An old document can hold one nobody picked.
    var storedTurn: String? { doc.reader?.turn }
    var isTurnChosen: Bool { doc.reader?.turnChosen == true }
    /// The byline, when the author shows it.
    var creator: String? {
        let name = publication.card.creator?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return name.isEmpty ? nil : name
    }
    /// What the document calls it: "comic", "manga", "webtoon", "strip" or "storybook". Nil where it does not say.
    var kind: String? { doc.format?.kind?.value }
    /// The line the author wrote for the end of the comic, in the comic's own language.
    var credits: String? { oneLine(doc.reader?.credits, most: 140) }
    /// The names of the lead and supporting cast in the document's order, six at most, as the web's End card has them.
    var leads: [String] {
        let stars = (doc.cast ?? []).filter { ["lead", "support"].contains($0.tier?.value ?? "support") }
        return Array(stars.compactMap { oneLine($0.name, most: 80) }.prefix(6))
    }
    /// Read to me is ready when the comic opens: the author's choice, else only in a picture book (the web's readAloudOf).
    var opensReadAloud: Bool { doc.reader?.readAloud ?? (kind == "storybook") }
    /// The series this is an issue of. The server names it only in a published comic, and only where the series is at
    /// least as public.
    var series: PublishedSeriesPointer? { doc.issueOf?.value }

    var needsWebRenderer: Bool { pages(in: selectedLanguage).contains(where: \.needsWebRenderer) }

    /// The page about the cast, where the book has one.
    private let castPage: CastPage?

    init(data: Data, for link: PublishedComicLink) throws {
        struct Envelope: Decodable {
            let publication: Publication
            let doc: Snapshot
            let urls: [String: String]
        }
        guard let payload = try? JSONDecoder().decode(Envelope.self, from: data) else { throw PublishedComicError.unavailable }
        self.link = link
        own = nil
        publication = payload.publication
        preview = try PublishedComicPreview(publication: payload.publication, for: link)
        guard !(link.isEmbed && payload.publication.allowEmbed == false) else { throw PublishedComicError.inactive }
        // Older share cards omitted their rating; an explicit unsupported rating must never be shown.
        if payload.publication.rating != nil && preview.rating == nil { throw PublishedComicError.inactive }
        doc = payload.doc
        guard doc.hasSoundPages else { throw PublishedComicError.unavailable }

        let source = doc.format?.language ?? payload.publication.defaultLang ?? "en"
        var available = [source]
        for code in payload.publication.languages where matchEdition(code, in: available) == nil {
            available.append(code)
        }
        languages = available
        defaultLanguage = matchEdition(payload.publication.defaultLang, in: available) ?? source
        selectedLanguage = matchEdition(link.language, in: available) ?? defaultLanguage

        // publicComic.ts emits exact anonymous object URLs for the opaque copy of THIS publication.
        // Never accept a direct URL in a document, foreign object origin, or arbitrary path from the map.
        let renders = [doc.cover?.render].compactMap { $0 } + doc.pages.compactMap(\.render)
        var key: Substring?
        var resolved: [String: Artwork] = [:]
        for render in renders where render.withheld != "safety" {
            guard let path = render.asset?.path, !path.isEmpty else { continue }
            guard let value = payload.urls[path], value == PublicAsset.storage + path,
                  let url = URL(string: value), PublicAsset.artwork.accepts(url) else { throw PublishedComicError.unavailable }
            let candidate = path.split(separator: "/")[1]
            guard key == nil || key == candidate else { throw PublishedComicError.unavailable }
            key = candidate
            resolved[path] = Artwork(url: url, copies: render.asset?.copies ?? [], urls: payload.urls, key: candidate)
        }
        castPage = doc.castPage
        // Without one of these only its own page is not whole.
        for path in doc.extraPictures where resolved[path] == nil {
            guard let value = payload.urls[path], value == PublicAsset.storage + path,
                  let url = URL(string: value), PublicAsset.artwork.accepts(url) else { continue }
            let candidate = path.split(separator: "/")[1]
            guard key == nil || key == candidate else { continue }
            key = candidate
            resolved[path] = Artwork(url: url, copies: [], urls: [:], key: candidate)
        }
        artwork = resolved
        letterBook = doc.isDrawnHere ? LetterBook(answer: data) : nil
        recordings = doc.castAudio?.resolved(urls: payload.urls, key: key) ?? [:]
        let editions = languages.map(edition(in:))
        let names = doc.pages.sorted { $0.n < $1.n }.map { page in
            editions.flatMap { pictureNames(of: page, by: maker(of: page, edition: $0)) }
        }
        pagePictures = names.map { Self.each($0.compactMap { artwork[$0]?.url }) }.filter { !$0.isEmpty }
    }

    private static func each(_ urls: [URL]) -> [URL] {
        var seen: Set<URL> = []
        return urls.filter { seen.insert($0).inserted }
    }

    private func maker(of page: Snapshot.Page, edition: Snapshot.Edition?) -> PageMaker {
        let words = (page.panels ?? []).flatMap { $0.lines ?? [] }.map { edition?.lines?[$0.id]?.text ?? $0.text }
        return PageMaker(of: PageMaker.Parts(
            isFramed: page.isFramed, isDesigned: doc.isDesigned, hasOverlays: !page.overlays.isEmpty,
            hasStickers: page.overlays.contains { $0.src?.value?.lib != nil }, isMoving: page.motion != nil,
            hasTooManyWords: doc.format?.lettering != "in_art" && !LetterSource.isLettered(words)
        ))
    }

    /// The pictures the app may show for a page.
    private func pictureNames(of page: Snapshot.Page, by maker: PageMaker) -> [String] {
        guard page.render?.withheld != "safety" else { return [] }
        let drawing = [page.render?.asset?.path].compactMap { $0 }
        guard maker == .sheet else { return drawing }
        return (page.showsDrawing ? drawing : []) + page.extraPictures
    }

    /// The person's own comic (docs/ios/README.md § 2.1), at `page` and in `language` where it has them. Its pictures and
    /// recordings have addresses of the app's own (`OwnComicFile`), which whoever loads them turns into links: a link that
    /// did not come loses one page its picture, never the book.
    init(own manifest: OwnComicManifest, page: Int? = nil, language: String? = nil) throws {
        struct Envelope: Decodable { let doc: Snapshot }
        guard let payload = try? JSONDecoder().decode(Envelope.self, from: manifest.answer), payload.doc.hasSoundPages else {
            throw PublishedComicError.unavailable
        }
        let comic = manifest.comic
        link = nil
        own = comic
        doc = payload.doc
        publication = Publication(
            slug: "", visibility: "own", languages: comic.languages, defaultLang: comic.defaultLang, rating: nil,
            startPage: page, allowEmbed: nil,
            card: Publication.Card(v: 1, title: comic.title, description: comic.description, pageCount: comic.pageCount,
                                   creator: nil, aspect: comic.aspect, i18n: nil)
        )
        preview = PublishedComicPreview(own: comic)
        let source = doc.format?.language ?? comic.defaultLang
        var available = [source]
        for code in comic.languages where matchEdition(code, in: available) == nil { available.append(code) }
        languages = available
        defaultLanguage = matchEdition(comic.defaultLang, in: available) ?? source
        selectedLanguage = matchEdition(language, in: available) ?? defaultLanguage

        // All of a comic's files share one key.
        var key: Substring?
        func file(_ name: String?) -> OwnComicFile? {
            guard let file = name.flatMap(OwnComicFile.init(_:)), key == nil || key == file.key else { return nil }
            key = file.key
            return file
        }
        var known: [String: Artwork] = [:]
        for render in ([doc.cover?.render] + doc.pages.map(\.render)).compactMap({ $0 }) where render.withheld != "safety" {
            guard let picture = file(render.asset?.path), !picture.isRecording else { continue }
            known[picture.name] = Artwork(url: picture.address, copies: render.asset?.copies ?? []) { name in
                manifest.opens(name) ? file(name)?.address : nil
            }
        }
        castPage = doc.castPage
        for name in doc.extraPictures where known[name] == nil {
            guard let picture = file(name), !picture.isRecording else { continue }
            known[picture.name] = Artwork(url: picture.address, copies: []) { _ in nil }
        }
        artwork = known
        letterBook = doc.isDrawnHere ? LetterBook(answer: manifest.answer, version: manifest.version) : nil
        // Their links come only once the voice has asked for an edition's.
        recordings = doc.castAudio?.resolved { name in
            file(name).flatMap { $0.isRecording ? $0.address : nil }
        } ?? [:]
    }

    /// Whether the person's own comic opens in the web's reader as a whole: the answer does not carry all of it, or none of
    /// its drawn pages can be put together here. One such page among others shows its drawing and the way to the studio.
    var needsWebReader: Bool {
        let drawn = pages(in: selectedLanguage).filter { $0.number > 0 && !$0.isWithheld }
        return own?.webOnly == true || !drawn.isEmpty && drawn.allSatisfy(\.needsWebRenderer)
    }

    /// How many pages of the person's own comic are drawn, of the ones it is to have; nil for a published one. A withheld
    /// page was drawn as well, though the server counts only the pages it can show.
    var progress: (drawn: Int, planned: Int)? {
        own.map { ($0.drawnPages + doc.pages.filter { $0.render?.withheld == "safety" }.count, $0.pageCount) }
    }

    /// The same book as another link to its comic opens it: at that link's page and in its edition. Nil when the link is
    /// not to this comic, or may not show it.
    func opened(by link: PublishedComicLink) -> PublishedBook? {
        guard link.slug == self.link?.slug, !(link.isEmbed && publication.allowEmbed == false),
              let preview = try? PublishedComicPreview(publication: publication, for: link) else { return nil }
        var book = self
        book.link = link
        book.preview = preview
        book.selectedLanguage = matchEdition(link.language, in: languages) ?? defaultLanguage
        return book
    }

    /// The width of a page over its height, as the card says it ("2:3"); nil when it does not, or says nothing usable.
    var pageShape: Double? {
        let sides = (publication.card.aspect ?? "").split(separator: ":").compactMap { Double($0) }
        guard sides.count == 2, sides[0] > 0, sides[1] > 0 else { return nil }
        return min(3, max(1.0 / 3, sides[0] / sides[1]))
    }

    func title(in language: String) -> String {
        let edition = edition(in: language)
        return [edition?.cover?.title?.text, doc.cover?.title, edition?.brief?.title?.text, doc.brief?.title,
                publication.card.i18n?[language]?.title, publication.card.title].compactMap { $0 }.first { !$0.isEmpty } ?? preview.title
    }

    private func edition(in language: String) -> Snapshot.Edition? {
        guard let code = matchEdition(language, in: languages), let editions = doc.i18n?.editions else { return nil }
        return editions[code]
    }

    func pages(in language: String) -> [PublishedBookPage] {
        let edition = edition(in: language)
        let audioEdition = recordings[language] != nil ? language : matchEdition(language, in: recordings.keys.sorted())
        let clips = audioEdition.flatMap { recordings[$0] } ?? [:]
        var output: [PublishedBookPage] = []
        let sourceLanguage = doc.format?.language ?? defaultLanguage
        func letters(of page: String) -> LetterSource? {
            letterBook.map { LetterSource(book: $0, page: page, language: language) }
        }
        if let cover = doc.cover, let render = cover.render, render.isReadable {
            let title = title(in: language)
            let titleLanguage = title == self.title(in: sourceLanguage) ? sourceLanguage : language
            let tagline = edition?.cover?.tagline?.text ?? cover.tagline ?? ""
            let coverLines = [PublishedTranscriptRun(title, titleLanguage),
                              PublishedTranscriptRun(tagline, tagline == cover.tagline ? sourceLanguage : language),
                              PublishedTranscriptRun(cover.readerAlt ?? "", "en")]
            let runs = PublishedTranscriptRun.join(coverLines.filter { !$0.text.isEmpty }.map { [$0] }, separator: "\n")
            let narration = cover.narration(brief: doc.brief, edition: edition, source: sourceLanguage, language: language,
                                            clips: clips)
            output.append(PublishedBookPage(id: "cover", number: 0,
                                            imageURL: image(for: render)?.url, transcriptRuns: runs,
                                            script: Snapshot.Cover.script(title: coverLines[0], tagline: coverLines[1],
                                                                          picture: coverLines[2], narration: narration),
                                            narrationLines: narration, panels: [],
                                            isWithheld: render.withheld == "safety",
                                            needsWebRenderer: false,
                                            letters: cover.hasLetters ? letters(of: LetterSource.cover) : nil,
                                            smallImageURL: image(for: render)?.small,
                                            mediumImageURL: image(for: render)?.medium))
        }
        if let recap = doc.recapPage, let letters = letters(of: RecapPage.id) {
            output.append(page(of: recap, letters: letters, language: sourceLanguage))
        }
        if let castPage, let letters = letters(of: CastPage.id) {
            output.append(page(of: castPage, letters: letters, names: sourceLanguage, clip: clips[CastPage.id]))
        }
        let names = (doc.cast ?? []).reduce(into: [String: String]()) { $0[$1.id] = $1.name }
        let letteringInArt = doc.format?.lettering == "in_art"
        for page in doc.pages.sorted(by: { $0.n < $1.n }) {
            guard page.render?.isReadable == true || page.artMode == "panels" else { continue }
            let lines = (page.panels ?? []).flatMap { $0.lines ?? [] }.filter { !$0.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
            let maker = maker(of: page, edition: edition)
            let picture = image(for: page.render)
            let places = page.places(rtl: isRightToLeft)
            var sheet: PageSheet?
            if maker == .sheet, let letters = letters(of: page.id) {
                sheet = PageSheet(letters: letters, pictures: pictureNames(of: page, by: maker).compactMap { name in
                    artwork[name].map { PageSheet.Picture(name: name, url: $0.url) }
                })
            }
            output.append(PublishedBookPage(id: page.id, number: page.n, imageURL: picture?.url,
                                            transcriptRuns: page.transcript(edition: edition, names: names, rtl: isRightToLeft,
                                                                            source: sourceLanguage, language: language),
                                            script: page.script(edition: edition, names: names, rtl: isRightToLeft,
                                                                source: sourceLanguage, language: language),
                                            narrationLines: page.narration(edition: edition, names: names, rtl: isRightToLeft,
                                                                          source: sourceLanguage, language: language, clips: clips),
                                            panels: places.map(\.place),
                                            isWithheld: page.render?.withheld == "safety", needsWebRenderer: maker == .web,
                                            letters: maker == .drawing && !letteringInArt && !lines.isEmpty
                                                ? letters(of: page.id) : nil,
                                            sheet: sheet,
                                            panelNames: Dictionary(places.map { ($0.name, $0.place) }) { first, _ in first },
                                            isFramed: page.isFramed,
                                            smallImageURL: picture?.small, mediumImageURL: picture?.medium,
                                            chapter: page.chapter))
        }
        return output
    }

    private func page(of recap: RecapPage, letters: LetterSource, language: String) -> PublishedBookPage {
        let lines = [PageTranscript.Line(id: RecapPage.id, kind: .spoken(.title), text: RecapPage.title, language: "en"),
                     PageTranscript.Line(id: "\(RecapPage.id).text", kind: .spoken(.caption), text: recap.text, language: language)]
        return PublishedBookPage(id: RecapPage.id, number: 0, imageURL: nil,
                                 // VoiceOver says the page's name before them.
                                 transcriptRuns: [PublishedTranscriptRun(recap.text, language)],
                                 script: PageTranscript(page: lines, panels: []), narrationLines: [], panels: [],
                                 isWithheld: false, needsWebRenderer: false, sheet: PageSheet(letters: letters, pictures: []))
    }

    /// The names are in the comic's own language and the rest of the page is in English, as the web has it.
    private func page(of cast: CastPage, letters: LetterSource, names language: String, clip: URL?) -> PublishedBookPage {
        let heading = PageTranscript.Line(id: CastPage.id, kind: .spoken(.title), text: CastPage.title + ".", language: "en",
                                          narrationID: NarrationScript.lineID(page: CastPage.id, key: CastPage.id))
        let lines = cast.figures.enumerated().map { place, figure in
            PageTranscript.Line(id: "\(CastPage.id).\(place)", kind: .picture, text: "\(figure.name), \(figure.role).",
                                language: language)
        }
        return PublishedBookPage(id: CastPage.id, number: 0, imageURL: nil,
                                 // VoiceOver says the page's name before them.
                                 transcriptRuns: PublishedTranscriptRun.join(cast.figures.map {
                                     [PublishedTranscriptRun($0.name, language), PublishedTranscriptRun(", \($0.role).", "en")]
                                 }, separator: "\n"),
                                 script: PageTranscript(page: [heading] + lines, panels: []),
                                 narrationLines: [PublishedNarrationLine(text: cast.spoken, language: "en", clipURL: clip,
                                                                         key: CastPage.id)],
                                 panels: [], isWithheld: false, needsWebRenderer: false,
                                 sheet: PageSheet(letters: letters, pictures: cast.figures.compactMap { figure in
                                     artwork[figure.picture].map { PageSheet.Picture(name: figure.picture, url: $0.url) }
                                 }))
    }

    private func image(for render: Snapshot.Render?) -> Artwork? {
        guard render?.withheld != "safety", let path = render?.asset?.path else { return nil }
        return artwork[path]
    }

    /// Every picture the book shows, the cover first, then the cast's and the pages in reading order. A kept comic has
    /// these files, never their smaller copies.
    var pictures: [URL] {
        let cover = [image(for: doc.cover?.render)?.url].compactMap { $0 }
        let cast = (castPage?.figures ?? []).compactMap { artwork[$0.picture]?.url }
        return Self.each(([cover, cast] + pagePictures).flatMap { $0 })
    }

    /// How many pages at the front stand alone where two show side by side. A page design puts its page numbers on the
    /// outer edges, so its book pairs as the design counts: the cover, and then the first page on the right. So does one
    /// with a page about its cast, and the story's pages keep their pairs. The design does not count the recap: it goes
    /// beside a first page that would be alone on the right, and elsewhere it stands alone.
    var pagesAlone: Int {
        let alone = pagesAloneWithoutRecap
        guard doc.recapPage != nil else { return alone }
        return alone == 2 ? 1 : alone + 1
    }

    private var pagesAloneWithoutRecap: Int {
        guard doc.isDesigned || castPage != nil else { return 1 }
        guard doc.cover?.render?.isReadable == true else { return 0 }
        return doc.book?.firstPageRight == false ? 1 : 2
    }

    /// Every recorded line, in every edition.
    var recordedLines: [URL] {
        recordings.values.flatMap(\.values).sorted { $0.absoluteString < $1.absoluteString }
    }

    func initialPage(in pages: [PublishedBookPage]) -> Int {
        index(for: max(0, link?.page ?? publication.startPage ?? 0), in: pages)
    }

    /// The web reader resolves undrawn page numbers to the nearest numbered page, earlier first on a tie. A `place` finds
    /// the recap and the cast's page too.
    func index(for pageNumber: Int, in pages: [PublishedBookPage]) -> Int {
        guard pageNumber > 0 else { return pages.firstIndex { $0.place == pageNumber } ?? 0 }
        let page = min(pageNumber, 500)
        return pages.indices.filter { pages[$0].number > 0 }.min {
            abs(pages[$0].number - page) < abs(pages[$1].number - page)
        } ?? 0
    }

    /// Where the person is once a page may have gone from the comic: on the same page, or on the one before it. A `place`
    /// finds the recap and the cast's page too.
    func index(atOrBefore pageNumber: Int, in pages: [PublishedBookPage]) -> Int {
        guard pageNumber > 0 else { return index(for: pageNumber, in: pages) }
        return pages.lastIndex { $0.number <= pageNumber } ?? 0
    }

    /// The page on the web, for whoever has the link. The person's own comic has no such page.
    func webURL(page: Int, language: String) -> URL? {
        guard let link else { return nil }
        guard var parts = URLComponents(url: link.url, resolvingAgainstBaseURL: false) else { return link.url }
        parts.queryItems = [URLQueryItem(name: "p", value: String(min(500, max(0, page)))),
                            URLQueryItem(name: "lang", value: matchEdition(language, in: languages) ?? defaultLanguage)]
        return parts.url ?? link.url
    }
}

/// A picture's file and its smaller copies.
private struct Artwork: Sendable {
    let url: URL
    let small: URL?
    let medium: URL?

    /// A copy is used only where the answer names its public address and it belongs to the page's own publication. With
    /// any other the page has its full file, as a comic published before there were copies.
    init(url: URL, copies: [Snapshot.Asset.Copy], urls: [String: String], key: Substring) {
        self.init(url: url, copies: copies) { path in
            guard path.hasPrefix("pub/\(key)/"), let value = urls[path], value == PublicAsset.storage + path,
                  let address = URL(string: value), PublicAsset.artwork.accepts(address) else { return nil }
            return address
        }
    }

    init(url: URL, copies: [Snapshot.Asset.Copy], address: (String) -> URL?) {
        let usable = copies.compactMap { copy in address(copy.path).map { (width: copy.w, url: $0) } }
        func narrowest(from width: Double) -> URL? {
            usable.filter { $0.width >= width }.min { $0.width < $1.width }?.url
        }
        self.url = url
        small = narrowest(from: 400)
        medium = narrowest(from: 1_000)
    }
}

private struct Snapshot: Decodable, Sendable {
    struct Format: Decodable { let language, readingDirection, lettering: String?; let kind: Candidate<String>? }
    struct Book: Decodable {
        struct Previously: Decodable { let on: Bool?; let text: String? }
        let castPage, firstPageRight: Bool?
        let previously: Candidate<Previously>?
    }
    struct Design: Decodable { let id: String }
    struct Reader: Decodable {
        let turn, credits: String?
        let turnChosen, readAloud: Bool?
        private enum CodingKeys: String, CodingKey { case turn, credits, turnChosen, readAloud }

        // The comic is there without a setting that cannot be read.
        init(from decoder: Decoder) {
            let fields = try? decoder.container(keyedBy: CodingKeys.self)
            turn = try? fields?.decode(String.self, forKey: .turn)
            credits = try? fields?.decode(String.self, forKey: .credits)
            turnChosen = try? fields?.decode(Bool.self, forKey: .turnChosen)
            readAloud = try? fields?.decode(Bool.self, forKey: .readAloud)
        }
    }
    struct Brief: Decodable { let title, logline: String? }
    struct Character: Decodable {
        /// The picture of somebody in the cast: a cut figure in a publication, the whole model sheet in a comic of one's
        /// own. Which part shows is the engine's to say.
        struct Sheet: Decodable { let status: String?; let asset: Asset? }
        let id, name: String
        let tier: Candidate<String>?
        let kind: String?
        let sheet: Candidate<Sheet>?

        var member: CastPage.Member {
            let sheet = sheet?.value, asset = sheet?.asset
            let isShown = ["ready", "stale"].contains(sheet?.status) && asset?.hasSize == true && asset?.path.isEmpty == false
            return CastPage.Member(name: name, tier: tier?.value, kind: kind, picture: isShown ? asset?.path : nil)
        }
    }
    struct Asset: Decodable {
        /// A smaller copy of the picture, by its width.
        struct Copy: Decodable { let path: String; let w: Double }
        let path: String
        let copies: [Copy]
        let hasSize: Bool
        private enum CodingKeys: String, CodingKey { case path, variants, w, h }

        // Copies only save data: the page is there without one that cannot be read.
        init(from decoder: Decoder) throws {
            let fields = try decoder.container(keyedBy: CodingKeys.self)
            path = try fields.decode(String.self, forKey: .path)
            let variants = try? fields.decode([Candidate<Copy>].self, forKey: .variants)
            copies = (variants ?? []).compactMap(\.value)
            hasSize = [CodingKeys.w, .h].allSatisfy { ((try? fields.decode(Double.self, forKey: $0)) ?? 0) > 0 }
        }
    }
    struct Candidate<T: Decodable>: Decodable {
        let value: T?
        init(from decoder: Decoder) { value = try? T(from: decoder) }
    }
    struct Box: Decodable {
        let x, y, w, h: Double
        var place: NarrationPlace? { NarrationPlace(x: x, y: y, width: w, height: h) }
    }
    struct QC: Decodable { let panelBoxes: [Box]? }
    struct Render: Decodable {
        let asset: Asset?
        let withheld: String?
        let qc: QC?
        var isReadable: Bool { withheld == "safety" || asset?.path.isEmpty == false }
    }
    struct Cover: Decodable {
        let render: Render?
        let title, tagline, readerAlt, lettering, kicker: String?
        let badge: ComposedElement?
        /// A cover without words of its own gets its title over the art. Any cover gets its line above and its badge.
        var hasLetters: Bool { lettering == "overlay" || kicker?.isEmpty == false || badge != nil }

        func narration(brief: Brief?, edition: Edition?, source: String, language: String, clips: [String: URL]) -> [PublishedNarrationLine] {
            guard render?.withheld != "safety" else { return [] }
            // Cover words take precedence over the brief, as in the web narration script.
            let fields = [
                ("title", [title, brief?.title], [edition?.cover?.title?.text ?? title, edition?.brief?.title?.text ?? brief?.title]),
                ("tagline", [tagline, brief?.logline], [edition?.cover?.tagline?.text ?? tagline, edition?.brief?.logline?.text ?? brief?.logline])
            ]
            func firstWords(_ values: [String?]) -> String {
                values.compactMap { $0?.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ") }.first { !$0.isEmpty } ?? ""
            }
            return fields.compactMap { key, original, localized in
                let text = firstWords(localized)
                guard !text.isEmpty else { return nil }
                return PublishedNarrationLine(text: text, language: text == firstWords(original) ? source : language, clipURL: clips[key],
                                              key: key, kind: key == "title" ? .title : .tagline)
            }
        }

        /// The cover's own words, then what its picture shows.
        static func script(title: PublishedTranscriptRun, tagline: PublishedTranscriptRun, picture: PublishedTranscriptRun,
                           narration: [PublishedNarrationLine]) -> PageTranscript {
            func line(_ id: String, _ kind: PageTranscript.Line.Kind, _ words: PublishedTranscriptRun) -> PageTranscript.Line {
                let isRead = narration.contains { $0.key == id }
                return PageTranscript.Line(id: id, kind: kind, text: words.text, language: words.language,
                                       narrationID: isRead ? NarrationScript.lineID(page: "cover", key: id) : nil)
            }
            return PageTranscript(page: [line("title", .spoken(.title), title), line("tagline", .spoken(.tagline), tagline),
                                     line("picture", .picture, picture)].filter { !$0.text.isEmpty }, panels: [])
        }
    }
    struct Translation: Decodable { let text: String }
    struct EditionTitles: Decodable { let title, tagline, logline: Translation? }
    struct Edition: Decodable { let cover, brief: EditionTitles?; let lines: [String: Translation]? }
    struct Translations: Decodable { let editions: [String: Edition] }

    struct CastAudio: Decodable {
        private struct Clip: Decodable { let path: String; let ms: Double }
        private enum CodingKeys: String, CodingKey { case editions }
        private let editions: [String: [String: Clip]]

        // Accept usable recordings even if a neighboring line or edition is malformed.
        init(from decoder: Decoder) {
            typealias RawEdition = [String: Candidate<Clip>]
            let fields = try? decoder.container(keyedBy: CodingKeys.self)
            let values = try? fields?.decode([String: Candidate<RawEdition>].self, forKey: .editions)
            editions = (values ?? [:]).compactMapValues { $0.value?.compactMapValues(\.value) }
        }

        func resolved(urls: [String: String], key: Substring?) -> [String: [String: URL]] {
            guard let key else { return [:] }
            let prefix = "pub/\(key)/"
            return resolved { path in
                guard path.hasPrefix(prefix), let value = urls[path], value == PublicAsset.storage + path,
                      let url = URL(string: value), PublicAsset.audio.accepts(url) else { return nil }
                return url
            }
        }

        func resolved(_ address: (String) -> URL?) -> [String: [String: URL]] {
            editions.mapValues { edition in
                edition.compactMapValues { clip in clip.ms > 0 && clip.ms <= 600_000 ? address(clip.path) : nil }
            }
        }
    }
    struct Line: Decodable {
        let id, kind, text: String
        let speakerId, lang: String?
        let noTranslate: Bool?

        var lineKind: NarrationLineKind { NarrationLineKind(rawValue: kind) ?? .speech }

        /// Who says it; nobody by name for a caption or a sound, whoever the document gives them.
        func name(in names: [String: String], language: String) -> SpeakerName? {
            lineKind.isNarrators ? nil : SpeakerName(speakerId.flatMap { names[$0] }, language: language)
        }

        func words(edition: Edition?, source: String, language: String) -> PublishedTranscriptRun {
            let translation = noTranslate == true ? nil : edition?.lines?[id]?.text
            let value = (translation ?? text).trimmingCharacters(in: .whitespacesAndNewlines)
            return PublishedTranscriptRun(value, translation == nil ? lang ?? source : language)
        }

        func spoken(edition: Edition?, names: [String: String], source: String, language: String) -> [PublishedTranscriptRun] {
            let content = words(edition: edition, source: source, language: language)
            guard !content.text.isEmpty else { return [] }
            switch kind {
            case "caption": return [PublishedTranscriptRun("Caption: ", "en"), content]
            case "sfx": return [PublishedTranscriptRun("Sound effect: ", "en"), content]
            default:
                let speaker = speakerId.flatMap { names[$0] }
                let verb = ["thought": "thinks", "whisper": "whispers", "shout": "shouts"][kind] ?? "says"
                return [PublishedTranscriptRun(speaker ?? "Someone", speaker == nil ? "en" : source),
                        PublishedTranscriptRun(" \(verb): “", "en"), content, PublishedTranscriptRun("”", "en")]
            }
        }
    }
    /// A picture a page names besides its own drawing.
    struct Source: Decodable {
        let path: String?
        /// A sticker of the web's library in its place.
        let lib: ComposedElement?
        var name: String? { path.flatMap { $0.isEmpty ? nil : $0 } }
    }
    struct Panel: Decodable {
        struct Frame: Decodable {
            let box: Box?
            let src: Candidate<Source>?
            var picture: String? { src?.value?.name }
        }
        let id: String?
        let frame: Frame?
        let action: String?
        let lines: [Line]?
    }
    // Only their presence matters here.
    struct ComposedElement: Decodable {}
    /// Something that lies over the page: a picture, a shape or an effect. A guide line of the studio's is not printed.
    /// What cannot be read of it is left out here, as the engine says whether the page can be drawn.
    struct Overlay: Decodable {
        let print: Candidate<Bool>?
        let src: Candidate<Source>?
        var isPrinted: Bool { print?.value != false }
    }
    struct Page: Decodable {
        let id: String
        let n: Int
        let readerAlt, summary, artMode: String?
        let chapterTitle: Candidate<String>?
        let render: Render?
        let panels: [Panel]?
        let layers: [Overlay]?
        let motion: ComposedElement?

        var chapter: String? {
            let title = chapterTitle?.value?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            return title.isEmpty ? nil : title
        }
        var isFramed: Bool { artMode == "panels" }
        var overlays: [Overlay] { (layers ?? []).filter(\.isPrinted) }
        /// Frames that each have a picture of their own show nothing of the page's drawing.
        var showsDrawing: Bool {
            !isFramed || panels?.isEmpty != false || panels?.contains { $0.frame?.picture == nil || $0.frame?.box?.place == nil } == true
        }
        /// The names of the pictures in its frames and over it.
        var extraPictures: [String] {
            (isFramed ? (panels ?? []).compactMap { $0.frame?.picture } : [])
                + overlays.compactMap { $0.src?.value?.name }
        }

        func narration(edition: Edition?, names: [String: String], rtl: Bool, source: String, language: String,
                       clips: [String: URL]) -> [PublishedNarrationLine] {
            guard render?.withheld != "safety" else { return [] }
            return orderedPanels(rtl: rtl).flatMap { panel, box in
                let place = box.flatMap(\.place)
                return (panel.lines ?? []).compactMap { line -> PublishedNarrationLine? in
                    let words = line.words(edition: edition, source: source, language: language)
                    let text = words.text.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
                    guard !text.isEmpty else { return nil }
                    return PublishedNarrationLine(text: text, language: words.language, clipURL: clips[line.id], key: line.id,
                                                  kind: line.lineKind, speaker: line.speakerId,
                                                  name: line.name(in: names, language: source), place: place)
                }
            }
        }

        /// Where the page's panels are, in reading order.
        func places(rtl: Bool) -> [(name: String, place: NarrationPlace)] {
            guard render?.withheld != "safety" else { return [] }
            return orderedPanels(rtl: rtl).compactMap { panel, box in box?.place.map { (panel.id ?? "", $0) } }
        }

        /// The same words as `transcript`, line by line.
        func script(edition: Edition?, names: [String: String], rtl: Bool, source: String, language: String) -> PageTranscript {
            func line(_ id: String, _ kind: PageTranscript.Line.Kind, _ text: String?) -> PageTranscript.Line? {
                guard let text = text?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else { return nil }
                return PageTranscript.Line(id: id, kind: kind, text: text, language: source)
            }
            let about = [line("chapter", .chapter, chapter), line("picture", .picture, description)]
            return PageTranscript(page: about.compactMap { $0 }, panels: orderedPanels(rtl: rtl).enumerated().map { number, ordered in
                [line("panel \(number)", .picture, ordered.0.action)].compactMap { $0 }
                    + (ordered.0.lines ?? []).compactMap { line -> PageTranscript.Line? in
                        let words = line.words(edition: edition, source: source, language: language)
                        guard !words.text.isEmpty else { return nil }
                        return PageTranscript.Line(id: "line " + line.id, kind: .spoken(line.lineKind), text: words.text,
                                               language: words.language, name: line.name(in: names, language: source),
                                               narrationID: NarrationScript.lineID(page: id, key: line.id))
                    }
            })
        }

        /// What the picture shows, for somebody who cannot see it.
        private var description: String? { readerAlt?.isEmpty == false ? readerAlt : summary }

        func transcript(edition: Edition?, names: [String: String], rtl: Bool,
                        source: String, language: String) -> [PublishedTranscriptRun] {
            let descriptions = [chapter, description].compactMap { $0 }.filter { !$0.isEmpty }
            var paragraphs = descriptions.map { [PublishedTranscriptRun($0, source)] }
            for (i, (panel, _)) in orderedPanels(rtl: rtl).enumerated() {
                var words = [[PublishedTranscriptRun("Panel \(i + 1).", "en")]]
                if let action = panel.action, !action.isEmpty { words.append([PublishedTranscriptRun(action, source)]) }
                words.append(contentsOf: (panel.lines ?? []).map {
                    $0.spoken(edition: edition, names: names, source: source, language: language)
                })
                paragraphs.append(PublishedTranscriptRun.join(words, separator: " "))
            }
            return PublishedTranscriptRun.join(paragraphs, separator: "\n\n")
        }

        /// Row bands and direction follow shared/comic/readingOrder.ts when measured geometry is available.
        private func orderedPanels(rtl: Bool) -> [(Panel, Box?)] {
            let panels = panels ?? []
            let boxes: [Box]
            if isFramed, panels.allSatisfy({ $0.frame?.box != nil }) {
                boxes = panels.compactMap { $0.frame?.box }
            } else if let measured = render?.qc?.panelBoxes, measured.count == panels.count {
                boxes = measured
            } else {
                return panels.map { ($0, nil) }
            }
            let ordered = boxes.indices.filter { boxes[$0].w > 0 && boxes[$0].h > 0 }.sorted {
                (boxes[$0].y, boxes[$0].x) < (boxes[$1].y, boxes[$1].x)
            }
            var rows: [[Int]] = []
            for index in ordered {
                if let anchor = rows.last?.first, boxes[index].y - boxes[anchor].y <= 0.08 {
                    rows[rows.count - 1].append(index)
                } else {
                    rows.append([index])
                }
            }
            let visualOrder = rows.flatMap { row in
                row.sorted { rtl ? boxes[$0].x + boxes[$0].w > boxes[$1].x + boxes[$1].w : boxes[$0].x < boxes[$1].x }
            }
            let placed = Set(visualOrder)
            return (visualOrder + panels.indices.filter { !placed.contains($0) }).map { (panels[$0], boxes[$0]) }
        }
    }
    let format: Format?
    let reader: Reader?
    let book: Book?
    let cover: Cover?
    let brief: Brief?
    let cast: [Character]?
    let pageDesign: Design?
    let handmade: ComposedElement?
    let i18n: Translations?
    let castAudio: CastAudio?
    let issueOf: Candidate<PublishedSeriesPointer>?
    let pages: [Page]

    /// Few enough, each with a name and a number of its own. Numbers may leave gaps.
    var hasSoundPages: Bool {
        pages.count <= 500
            && pages.allSatisfy { (1...500).contains($0.n) && !["", "cover", RecapPage.id, CastPage.id].contains($0.id) }
            && Set(pages.map(\.id)).count == pages.count && Set(pages.map(\.n)).count == pages.count
    }
    /// The book's pages have a design of their own around their drawings.
    var isDesigned: Bool {
        pageDesign.map { $0.id != "classic" } ?? false && handmade == nil && format?.kind?.value != "webtoon"
    }
    /// The page with the story so far, where the book has one.
    var recapPage: RecapPage? {
        let previously = book?.previously?.value
        return RecapPage(isOn: previously?.on, text: previously?.text)
    }
    /// The page about the cast, where the book has one.
    var castPage: CastPage? {
        book?.castPage == true ? CastPage(of: (cast ?? []).map(\.member)) : nil
    }
    /// The names of the pictures it shows besides the drawings of its cover and pages.
    var extraPictures: [String] {
        (castPage?.figures.map(\.picture) ?? []) + pages.filter { $0.render?.withheld != "safety" }.flatMap(\.extraPictures)
    }
    /// The app draws something of it: letters, whole pages, the recap or the page about the cast.
    var isDrawnHere: Bool {
        cover?.hasLetters == true || format?.lettering != "in_art" || isDesigned || recapPage != nil || castPage != nil
            || pages.contains { $0.isFramed || !$0.overlays.isEmpty }
    }
}
