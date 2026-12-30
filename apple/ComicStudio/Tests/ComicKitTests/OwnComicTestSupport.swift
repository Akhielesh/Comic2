import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
@testable import ComicKit

/// An invented comic of the person's own, as the server gives it to read.
enum OwnComicFixture {
    static let key = "own0123456789abcdef012"
    static let comicID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"
    static let signed = ComicCatalogAPI.origin.absoluteString + "/storage/v1/object/sign/comic-assets/"

    static func name(_ page: Int) -> String { "pub/\(key)/page-\(page).webp" }
    static func file(_ page: Int) -> OwnComicFile { OwnComicFile(name(page))! }
    static func recording(_ line: Int) -> OwnComicFile {
        OwnComicFile("pub/\(key)/audio-" + String(format: "%012x", line) + ".wav")!
    }

    /// The link the server gives for a file in its `round`th answer.
    static func link(_ file: OwnComicFile, round: Int = 1) -> String {
        signed + (file.name.split(separator: "/").last ?? "") + "?token=round-\(round)"
    }

    static func answer(v: Int = 1, version: String = "0011223344556677", id: String = comicID, webOnly: Bool = false,
                       reports: Any? = nil, urls: [String: String]) -> Data {
        var object: [String: Any] = [
            "v": v, "version": version, "urls": urls, "linksLastSec": 150,
            "comic": ["id": id, "title": "Paper Boat", "description": "", "aspect": "2:3", "pageCount": 12,
                      "drawnPages": 4, "languages": ["en", "hi"], "defaultLang": "en", "webOnly": webOnly] as [String: Any],
            "doc": ["pages": [] as [Any]]
        ]
        if let reports { object["reports"] = reports }
        // The fixture is only made of what JSON has.
        return (try? JSONSerialization.data(withJSONObject: object)) ?? Data()
    }

    static func manifest(version: String = "0011223344556677", files: [OwnComicFile] = [file(1), file(2)],
                         round: Int = 1) throws -> OwnComicManifest {
        let urls = Dictionary(uniqueKeysWithValues: files.map { ($0.name, link($0, round: round)) })
        guard let manifest = try OwnComicManifest(answer: answer(version: version, urls: urls)) else {
            throw OwnComicManifest.Unreadable()
        }
        return manifest
    }
}

/// A clock that a test moves by hand. It goes on while the device sleeps, as the real one does.
final class HandClock: @unchecked Sendable {
    private let lock = NSLock()
    private var time = ContinuousClock.now

    var now: ContinuousClock.Instant { lock.withLock { time } }
    func move(by seconds: Double) { lock.withLock { time = time.advanced(by: .seconds(seconds)) } }
}

/// The storage, which has every file until a test says otherwise. It has only `send`, so nothing can go through a file.
final class StorageStub: HTTPTransport, @unchecked Sendable {
    private let lock = NSLock()
    private var answers: [String: Int] = [:]
    private var sent: [URLRequest] = []
    private var bodies: [String: Data] = [:]
    private var failure: URLError?
    private var isSlow = false

    /// The links' tokens this file is refused with; `status` for each of them.
    func refuse(_ file: OwnComicFile, round: Int, status: Int = 403) {
        lock.withLock { answers[OwnComicFixture.link(file, round: round)] = status }
    }

    func hold(_ file: OwnComicFile, _ body: Data) {
        lock.withLock { bodies[file.name.split(separator: "/").last.map(String.init) ?? ""] = body }
    }

    func fail(_ code: URLError.Code?) { lock.withLock { failure = code.map { URLError($0) } } }

    /// While it is slow, requests arrive and no answer leaves.
    func isSlow(_ isSlow: Bool) { lock.withLock { self.isSlow = isSlow } }

    var requests: [URLRequest] { lock.withLock { sent } }

    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let (status, body, failure) = lock.withLock { () -> (Int, Data, URLError?) in
            sent.append(request)
            let url = request.url
            return (answers[url?.absoluteString ?? ""] ?? 200, bodies[url?.lastPathComponent ?? ""] ?? Data("art".utf8),
                    self.failure)
        }
        if let failure { throw failure }
        await Task.yield()
        while lock.withLock({ isSlow }) { try await Task.sleep(nanoseconds: 1_000_000) }
        guard let url = request.url, let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: nil,
                                                                    headerFields: nil) else { throw URLError(.badURL) }
        return (status == 200 ? body : Data(), response)
    }
}

/// The server's side of new links: a new round of them for each time it is asked.
final class RenewalStub: @unchecked Sendable {
    typealias Reply = @Sendable (_ round: Int) async throws -> OwnComicManifest?

    private let lock = NSLock()
    private var asked: [String?] = []
    private var reply: Reply
    private var heard: [OwnComicFiles.News] = []
    private var renewed = 0

    init(_ reply: @escaping Reply = { try OwnComicFixture.manifest(round: $0) }) { self.reply = reply }

    var count: Int { lock.withLock { asked.count } }
    /// The edition each request asked the recordings of.
    var editions: [String?] { lock.withLock { asked } }
    /// What was told of the comic; that there are new links is only counted.
    var news: [OwnComicFiles.News] { lock.withLock { heard } }
    var renewals: Int { lock.withLock { renewed } }

    func answers(_ reply: @escaping Reply) { lock.withLock { self.reply = reply } }
    func hear(_ news: OwnComicFiles.News) {
        lock.withLock {
            if case .renewed = news { renewed += 1 } else { heard.append(news) }
        }
    }

    func ask(_ audio: String? = nil) async throws -> OwnComicManifest? {
        let (reply, round) = lock.withLock { () -> (Reply, Int) in
            asked.append(audio)
            return (self.reply, asked.count + 1)
        }
        // Long enough for everybody else to come and wait as well.
        try await Task.sleep(nanoseconds: 20_000_000)
        return try await reply(round)
    }
}
