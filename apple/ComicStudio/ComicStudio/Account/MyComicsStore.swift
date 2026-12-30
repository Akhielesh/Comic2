import Accessibility
import CryptoKit
import Foundation
import Observation
import UIKit

/// The person's comics for My comics: the kept copy at once, then the server's list. Reads happen when the screen
/// appears, when the app comes back, when the Studio closes and when the person pulls, never on a timer. The copy and the
/// covers live in the caches folder, under the account they belong to, and go when it signs out.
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
    /// The list was read since the person came to the app, so it may say what is happening now. A kept copy never does.
    private(set) var isCurrent = false
    /// What happened while the person was away, until it has been on screen for its time.
    private(set) var awayLine: String?
    /// The comics that are being deleted, until the service has answered.
    private(set) var deleting: Set<String> = []

    @ObservationIgnored private var owner: String?
    /// When the server's list last came.
    @ObservationIgnored private(set) var lastRead: Date?
    @ObservationIgnored private var reading: Task<Void, Never>?
    /// Deleted while a list was on its way that may still have them.
    @ObservationIgnored private var goneMeanwhile: Set<String> = []
    /// The public links of the last list, for what the Library is told when the next one has others.
    @ObservationIgnored private var links = PublicLinkChanges.Memory()
    @ObservationIgnored private let pictures = NSCache<NSString, Cover>()
    @ObservationIgnored private var absence = MyComicsAbsence()
    /// When the line has been there long enough; nil until somebody sees it.
    @ObservationIgnored private var awayLineEnd: Date?
    /// The Studio was open since the last read, and the list does not know yet what was done there.
    @ObservationIgnored private var studioWasOpen = false

    private init() {
        pictures.totalCostLimit = 24 * 1_024 * 1_024
        follow(UIApplication.didEnterBackgroundNotification) { store in
            store.awayLine = nil
            store.absence.leave(at: Date())
            store.keepAbsence()
            // The app may be stopped as soon as this returns, and ended without another word.
            Self.files.sync {}
        }
        follow(UIApplication.willEnterForegroundNotification) { store in
            store.absence.comeBack(at: Date())
            store.keepAbsence()
            if MyComicsRefresh.isDue(lastRead: store.lastRead, now: Date()) { store.isCurrent = false }
        }
    }

    private func follow(_ name: Notification.Name, _ act: @escaping @MainActor @Sendable (MyComicsStore) -> Void) {
        _ = NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated {
                if let self { act(self) }
            }
        }
    }

    private struct KeptList: Codable {
        let comics: [MyComic]
    }

    /// A cover as it was decoded, for at most so many pixels on the longer side.
    private final class Cover {
        let image: UIImage
        let pixels: Int

        init(_ image: UIImage, pixels: Int) {
            self.image = image
            self.pixels = pixels
        }
    }

    // MARK: The list

    /// How many comics wait for the person, for the tab's badge. Before the first read it is the kept copy's number.
    var needsYou: Int { MyComic.needingYou(comics ?? []) }

    /// Shows the copy kept for this person; somebody else's is never shown.
    func open(for person: AccountUser) {
        guard owner != person.id else { return }
        reset()
        owner = person.id
        if let data = Self.kept(Self.listFile(person.id)) {
            comics = (try? JSONDecoder().decode(KeptList.self, from: data))?.comics
        }
        // What an earlier test did to its list is no news in the next one.
        links.open(for: person.id, kept: WindowRestoration.isOn ? comics : nil)
        guard WindowRestoration.isOn, let data = Self.kept(Self.absenceFile(person.id)),
              let kept = try? JSONDecoder().decode(MyComicsAbsence.self, from: data) else { return }
        absence = kept
        absence.comeBack(at: Date())
    }

    /// Reads the list again if the last read is old enough, after the Studio was open, or whenever the person asked for
    /// it. `isInFront` is false while something lies over the list: nobody is told anything then, and what is done in the
    /// Studio still counts afterwards.
    func refresh(asked: Bool = false, isInFront: Bool = true) async {
        guard let owner else { return }
        while let reading {
            await reading.value
            // That read may have started before the Studio closed.
            guard isInFront, studioWasOpen else { return }
        }
        guard asked || hasFailed || (isInFront && studioWasOpen)
                || MyComicsRefresh.isDue(lastRead: lastRead, now: Date()) else { return }
        if isInFront { studioWasOpen = false }
        // Its own task: leaving the screen, or letting go of the pull, does not throw the answer away.
        let task = Task { await read(for: owner, isInFront: isInFront) }
        reading = task
        await task.value
    }

    private func read(for person: String, isInFront: Bool) async {
        isReading = true
        goneMeanwhile = []
        var list: [MyComic]?
        var hasEnded = false
        do {
            list = try await AccountSession.shared.api.myComics(after: comics ?? [])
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
        isCurrent = list != nil
        guard var list else { return }
        list.removeAll { goneMeanwhile.contains($0.id) }
        lastRead = Date()
        let before = comics
        comics = list
        // The Studio may have opened while the answer was on its way: then the next read is the one to compare with.
        if isInFront, !studioWasOpen {
            let tells = absence.readList()
            keepAbsence()
            // The line over the tabs tells of the comic it follows.
            let told = StudioRunFollower.shared.toldComic
            if tells, let line = before.flatMap({ WhileAway.line(from: $0.filter { $0.id != told }, to: list) }) {
                awayLine = line
                awayLineEnd = nil
            }
        }
        retryCovers()
        keep(list, for: person)
        LibraryStore.shared.linksChanged(links.read(list, of: person))
    }

    /// The Studio is on screen, where the person sees everything that happens to their comics.
    func studioOpened() {
        if let person = AccountSession.shared.user { open(for: person) }
        studioWasOpen = true
        absence.openStudio()
        keepAbsence()
    }

    /// My comics shows the line now: it is spoken once, and goes when its time is over. Cancelled, it stays for the next
    /// call, which waits only for the rest.
    func showAwayLine() async {
        guard let line = awayLine else { return }
        if awayLineEnd == nil {
            awayLineEnd = Date().addingTimeInterval(WhileAway.stay)
            var spoken = AttributedString(line)
            // It waits for what VoiceOver is saying of the screen.
            spoken.accessibilitySpeechAnnouncementPriority = .low
            AccessibilityNotification.Announcement(spoken).post()
        }
        try? await Task.sleep(for: .seconds(max(0, awayLineEnd?.timeIntervalSinceNow ?? 0)))
        if !Task.isCancelled { awayLine = nil }
    }

    /// Signing out: nothing of the account's comics stays on the device.
    func forget() {
        reset()
        owner = nil
        LibraryStore.shared.forgetOwnLinks()
        guard let folder = Self.folder else { return }
        // After what is still being written of the account.
        Self.files.sync { try? FileManager.default.removeItem(at: folder) }
    }

    private func reset() {
        reading?.cancel()
        reading = nil
        isReading = false
        hasFailed = false
        lastRead = nil
        isCurrent = false
        studioWasOpen = false
        awayLine = nil
        absence = MyComicsAbsence()
        deleting = []
        goneMeanwhile = []
        links = PublicLinkChanges.Memory()
        comics = nil
        pictures.removeAllObjects()
    }

    // MARK: Deleting

    enum Deletion {
        case gone
        case stillThere
        /// The person has signed out meanwhile, or is deleting it already: there is nobody to tell.
        case nobodyWaits
    }

    /// Deletes one of the comics for good, because the person has just asked for it and said yes. The card stays, half
    /// there, until the service has answered.
    func delete(_ comic: MyComic) async -> Deletion {
        guard let person = owner, !deleting.contains(comic.id) else { return .nobodyWaits }
        // What the question was asked about may have moved on.
        guard let comic = comics?.first(where: { $0.id == comic.id }) else { return .gone }
        guard comic.canBeDeleted, !StudioRunFollower.shared.isBusy(with: comic) else { return .stillThere }
        deleting.insert(comic.id)
        let isGone = await isDeleted(comic.id, of: person)
        guard owner == person else { return .nobodyWaits }
        deleting.remove(comic.id)
        guard isGone else { return .stillThere }
        drop(comic, of: person)
        return .gone
    }

    private func isDeleted(_ id: String, of person: String) async -> Bool {
        do {
            try await AccountSession.shared.api.deleteComic(id, of: person)
            return true
        } catch is AccountKeeper.Ending {
            await AccountSession.shared.sessionMayHaveEnded()
            return false
        } catch {
            if SignedInAPI.isRefusedDeletion(error) { return false }
        }
        // Whether it is gone, the list knows. A read that is on its way already may be from before.
        if isReading { await refresh() }
        guard owner == person, !NetworkStatus.shared.isOffline else { return false }
        await refresh(asked: true)
        return owner == person && !hasFailed && comics?.contains { $0.id == id } == false
    }

    /// Nothing in the app leads to the comic any more.
    private func drop(_ comic: MyComic, of person: String) {
        if isReading { goneMeanwhile.insert(comic.id) }
        if let path = comic.cover { pictures.removeObject(forKey: Self.fileName(path) as NSString) }
        if var list = comics, list.contains(where: { $0.id == comic.id }) {
            list.removeAll { $0.id == comic.id }
            comics = list
            keep(list, for: person)
        }
        // Also one that was made private again: its copy can still be here.
        if let slug = comic.slug {
            LibraryStore.shared.withdraw([slug])
            Task { await OfflineLibrary.shared.remove(slug) }
        }
        guard let id = UUID(uuidString: comic.id) else { return }
        StudioSession.shared.forget(id)
        StudioRunFollower.shared.forget(id)
    }

    // MARK: Covers

    func retryCovers() {
        coverRound += 1
    }

    /// The cover when it is in memory, so it is there in the first frame.
    func readyCover(of comic: MyComic) -> UIImage? {
        comic.cover.flatMap { pictures.object(forKey: Self.fileName($0) as NSString)?.image }
    }

    /// A comic's cover: from memory, then this device, then the server. It is decoded away from the main thread for a
    /// place of `longEdge` pixels. Nil shows the placeholder.
    func cover(of comic: MyComic, longEdge: CGFloat) async -> UIImage? {
        guard let path = comic.cover, let owner else { return nil }
        let name = Self.fileName(path)
        let pixels = min(Self.mostPixels, CoverCacheLedger.pixels(for: Double(longEdge)))
        if let ready = pictures.object(forKey: name as NSString), ready.pixels >= pixels { return ready.image }
        let file = Self.coversFolder(owner)?.appendingPathComponent(name)
        var data = await Self.read(file)
        let isKept = data != nil
        if data == nil { data = try? await AccountSession.shared.api.cover(path) }
        guard let data, let picture = await Self.decode(data, pixels: pixels), self.owner == owner else { return nil }
        if !isKept, let file { Self.write(to: file) { data } }
        // A larger place may have been quicker.
        if let ready = pictures.object(forKey: name as NSString), ready.pixels >= pixels { return ready.image }
        let count = picture.size.width * picture.scale * picture.size.height * picture.scale
        pictures.setObject(Cover(picture, pixels: pixels), forKey: name as NSString, cost: Int(count) * 4)
        return picture
    }

    /// The largest place a cover has: the studio's wait shows it at 160 points.
    private static let mostPixels = 720

    nonisolated private static func decode(_ data: Data, pixels: Int) async -> UIImage? {
        await Task.detached(priority: .userInitiated) { CoverImageLoader.decode(data, pixels: pixels) }.value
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

    private static func absenceFile(_ person: String) -> URL? {
        home(person)?.appendingPathComponent("absence.json")
    }

    private static func coversFolder(_ person: String) -> URL? {
        home(person)?.appendingPathComponent("covers", isDirectory: true)
    }

    /// A path or an id as a safe file name.
    private static func fileName(_ text: String) -> String {
        SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    private func keep(_ list: [MyComic], for person: String) {
        if let file = Self.listFile(person) {
            Self.write(to: file) { try? JSONEncoder().encode(KeptList(comics: list)) }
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

    private func keepAbsence() {
        guard let file = owner.flatMap(Self.absenceFile) else { return }
        Self.write(to: file) { [absence] in try? JSONEncoder().encode(absence) }
    }

    /// Everything is encoded and written here, away from the main thread and one after the other, so the last one stays
    /// and nothing of an account comes back after `forget`.
    nonisolated private static let files = DispatchQueue(label: "ai.dreamstreamstudio.comicstudio.mycomics.files",
                                                         qos: .utility)

    private static func write(to file: URL, _ make: @escaping @Sendable () -> Data?) {
        files.async {
            guard let data = make() else { return }
            try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(),
                                                     withIntermediateDirectories: true)
            try? data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        }
    }

    /// What was kept, after what is still being written.
    private static func kept(_ file: URL?) -> Data? {
        guard let file else { return nil }
        return files.sync { try? Data(contentsOf: file) }
    }

    private static func read(_ file: URL?) async -> Data? {
        guard let file else { return nil }
        return await Task.detached(priority: .userInitiated) { try? Data(contentsOf: file) }.value
    }
}
