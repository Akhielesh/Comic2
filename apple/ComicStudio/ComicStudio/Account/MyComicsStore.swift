import CryptoKit
import Foundation
import Observation
import UIKit

/// The person's comics for My comics: the kept copy at once, then the server's list. Reads happen when the screen
/// appears, when the app comes back and when the person pulls, never on a timer. The copy and the covers live in the
/// caches folder, under the account they belong to, and go when it signs out.
@MainActor
@Observable
final class MyComicsStore {
    static let shared = MyComicsStore()

    /// nil until a kept copy or the server's list is there.
    private(set) var comics: [MyComic]?
    /// The last read got no list. What was there stays.
    private(set) var hasFailed = false
    private(set) var isReading = false
    /// Goes up when the covers that could not load are worth another try: the server has answered, or the connection is
    /// back.
    private(set) var coverRound = 0

    @ObservationIgnored private var owner: String?
    @ObservationIgnored private var lastRead: Date?
    @ObservationIgnored private var reading: Task<Void, Never>?
    @ObservationIgnored private let pictures = NSCache<NSString, UIImage>()

    private init() {}

    private struct KeptList: Codable {
        let comics: [MyComic]
    }

    // MARK: The list

    /// Shows the copy kept for this person; somebody else's is never shown.
    func open(for person: AccountUser) {
        guard owner != person.id else { return }
        reset()
        owner = person.id
        guard let file = Self.listFile(person.id), let data = try? Data(contentsOf: file) else { return }
        comics = (try? JSONDecoder().decode(KeptList.self, from: data))?.comics
    }

    /// Reads the list again if the last read is old enough, or whenever the person asked for it.
    func refresh(asked: Bool = false) async {
        guard let owner else { return }
        if let reading { return await reading.value }
        guard asked || hasFailed || MyComicsRefresh.isDue(lastRead: lastRead, now: Date()) else { return }
        // Its own task: leaving the screen, or letting go of the pull, does not throw the answer away.
        let task = Task { await read(for: owner) }
        reading = task
        await task.value
    }

    private func read(for person: String) async {
        isReading = true
        var list: [MyComic]?
        var hasEnded = false
        do {
            list = try await AccountSession.shared.api.myComics()
        } catch is AccountKeeper.Ending {
            hasEnded = true
        } catch {
            // The kept list stays, and the screen says the read failed.
        }
        // Signed out, or somebody else, meanwhile: this answer is not theirs, and `reset` has tidied up.
        guard owner == person, !Task.isCancelled else { return }
        reading = nil
        isReading = false
        if hasEnded { return await AccountSession.shared.sessionMayHaveEnded() }
        hasFailed = list == nil
        guard let list else { return }
        lastRead = Date()
        comics = list
        retryCovers()
        keep(list, for: person)
    }

    /// Signing out: nothing of the account's comics stays on the device.
    func forget() {
        reset()
        owner = nil
        guard let folder = Self.folder else { return }
        try? FileManager.default.removeItem(at: folder)
    }

    private func reset() {
        reading?.cancel()
        reading = nil
        isReading = false
        hasFailed = false
        lastRead = nil
        comics = nil
        pictures.removeAllObjects()
    }

    // MARK: Covers

    func retryCovers() {
        coverRound += 1
    }

    /// The cover when it is in memory, so it is there in the first frame.
    func readyCover(of comic: MyComic) -> UIImage? {
        comic.cover.flatMap { pictures.object(forKey: Self.fileName($0) as NSString) }
    }

    /// A comic's cover: from memory, then this device, then the server. Nil shows the placeholder.
    func cover(of comic: MyComic) async -> UIImage? {
        guard let path = comic.cover, let owner else { return nil }
        let name = Self.fileName(path)
        if let picture = pictures.object(forKey: name as NSString) { return picture }
        let file = Self.coversFolder(owner)?.appendingPathComponent(name)
        var data = await Self.read(file)
        let isKept = data != nil
        if data == nil { data = try? await AccountSession.shared.api.cover(path) }
        guard let data, let picture = await UIImage(data: data)?.byPreparingForDisplay(), self.owner == owner else {
            return nil
        }
        pictures.setObject(picture, forKey: name as NSString)
        if !isKept, let file { Self.write(data, to: file) }
        return picture
    }

    /// The cover as it is kept on this device, for what the system shows of the comic. It never asks the server.
    func keptCover(at path: String) async -> Data? {
        guard let owner else { return nil }
        return await Self.read(Self.coversFolder(owner)?.appendingPathComponent(Self.fileName(path)))
    }

    // MARK: Files

    private static let folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?
        .appendingPathComponent("MyComics", isDirectory: true)

    private static func home(_ person: String) -> URL? {
        folder?.appendingPathComponent(fileName(person), isDirectory: true)
    }

    private static func listFile(_ person: String) -> URL? {
        home(person)?.appendingPathComponent("comics.json")
    }

    private static func coversFolder(_ person: String) -> URL? {
        home(person)?.appendingPathComponent("covers", isDirectory: true)
    }

    /// A path or an id as a safe file name.
    private static func fileName(_ text: String) -> String {
        SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    private func keep(_ list: [MyComic], for person: String) {
        if let file = Self.listFile(person), let data = try? JSONEncoder().encode(KeptList(comics: list)) {
            Self.write(data, to: file)
        }
        // Covers of comics that are gone, or that have a new cover, go too.
        guard let covers = Self.coversFolder(person) else { return }
        let wanted = Set(list.compactMap(\.cover).map(Self.fileName))
        Task.detached(priority: .utility) {
            let files = (try? FileManager.default.contentsOfDirectory(at: covers, includingPropertiesForKeys: nil)) ?? []
            for file in files where !wanted.contains(file.lastPathComponent) {
                try? FileManager.default.removeItem(at: file)
            }
        }
    }

    private static func write(_ data: Data, to file: URL) {
        try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    private static func read(_ file: URL?) async -> Data? {
        guard let file else { return nil }
        return await Task.detached(priority: .userInitiated) { try? Data(contentsOf: file) }.value
    }
}
