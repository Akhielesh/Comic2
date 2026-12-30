import Foundation
import Network
import Observation

/// Whose copies a read or a download is for, and where they are.
struct OfflineAccess: Sendable {
    let store: OfflineStore
    let owner: OfflineOwner
    /// The device says that it has no network at all.
    let isOffline: Bool
}

/// The comics kept on this device, as the screens see them: what is here, what is being downloaded and what the person
/// has set. The files and the rules are `OfflineStore`'s; who they belong to follows `AccountSession`.
@MainActor
@Observable
final class OfflineLibrary {
    static let shared = OfflineLibrary()

    /// The server's answer changed a copy, for a reader that has the comic open.
    struct Change: Equatable {
        let id = UUID()
        let slug: String
        /// What its link opens now, for a comic that is to come out again.
        var instead: PublishedInstead?
    }

    /// What the server says about keeping a comic, before the person decides.
    enum Offer {
        case ready(OfflineSnapshot, bytes: Int?)
        case refused(OfflineWords.Notice)
    }

    private(set) var shelf = OfflineShelf()
    private(set) var connection = OfflineConnection.free
    /// Whether there is no connection, for a screen that shows what is kept when there is none: nil until the device
    /// has said so and the copies have been read, just after the app has started.
    var isOffline: Bool? { knowsConnection && hasReadCopies ? connection == .none : nil }
    private var knowsConnection = false
    private var hasReadCopies = false
    private(set) var wifiOnly: Bool
    private(set) var limit: OfflineLimit
    /// The comic is gone, and its copy with it. The reader closes it.
    private(set) var withdrawal: Change?
    /// The comic shows other files than its copy did. The reader takes it as it is now.
    private(set) var renewal: Change?
    /// The files still to come, by comic. A comic is in here as long as its download runs.
    private var pending: [String: Set<URL>] = [:]
    /// The comics whose download stopped because the device is full.
    private var outOfRoom: Set<String> = []
    /// The series whose files are just being handed over: nothing of them is under way yet, and nothing is over.
    private var starting: Set<String> = []
    /// What went on while the app was closed has been taken in, so a download that is not running is over.
    private var knowsDownloads = false

    @ObservationIgnored let store: OfflineStore
    @ObservationIgnored private let network = PublicationNetwork.current
    @ObservationIgnored private var owner: OfflineOwner
    @ObservationIgnored private var opening: Task<Void, Never>?
    @ObservationIgnored private var fetcher: (any OfflineFetching)?
    @ObservationIgnored private var attempts: [URL: Int] = [:]
    @ObservationIgnored private let monitor = NWPathMonitor()
    @ObservationIgnored private var hasConnection = false
    @ObservationIgnored private var checking: Task<Void, Never>?
    @ObservationIgnored private var takingIn: Task<Void, Never>?
    /// The window each series was asked for in, which says how it ended.
    @ObservationIgnored private var askers: [String: Window] = [:]

    private struct Window {
        weak var screens: PresentationStack?
    }

    private static let wifiOnlyKey = "offline.wifiOnly"
    private static let limitKey = "offline.limit"
    private static let attemptLimit = 3

    private init() {
        let defaults = UserDefaults.standard
        wifiOnly = defaults.object(forKey: Self.wifiOnlyKey) as? Bool ?? true
        let limit = OfflineLimit(stored: defaults.integer(forKey: Self.limitKey))
        self.limit = limit
        owner = Self.currentOwner
        store = OfflineStore(root: Self.root(), limit: limit.bytes, changed: { owner, shelf in
            Task { @MainActor in OfflineLibrary.shared.show(shelf, of: owner) }
        })
    }

    private static func root() -> URL? {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
        #if DEBUG && targetEnvironment(simulator)
        // A UI test starts with nothing kept. COMIC_UI_TEST_OFFLINE_COPIES `keep` goes on with what the launch before
        // it, which had `fresh`, left in a folder of their own.
        if DebugLaunchRoute.isUITestLaunch {
            let folder = support?.appendingPathComponent("ComicStudio-Offline-UITest", isDirectory: true)
            if ProcessInfo.processInfo.environment["COMIC_UI_TEST_OFFLINE_COPIES"] != "keep", let folder {
                try? FileManager.default.removeItem(at: folder)
            }
            return folder
        }
        #endif
        return support?.appendingPathComponent("ComicStudio-Offline", isDirectory: true)
    }

    // MARK: Whose copies

    private static var currentOwner: OfflineOwner {
        let session = AccountSession.shared
        guard session.phase == .signedIn, let id = session.user?.id else { return .reader }
        return .account(id)
    }

    /// Called at launch, so an account that ended while the app was closed leaves nothing behind. Calling it again
    /// changes nothing. It waits until it is known who is signed in: opening the shelf clears everybody else's copies.
    func start() {
        guard opening == nil, AccountSession.shared.isRead else { return }
        owner = Self.currentOwner
        watchConnection()
        watchAccount()
        openShelf()
    }

    private func openShelf() {
        let before = opening
        let owner = owner
        opening = Task {
            await before?.value
            await store.open(owner)
        }
        Task {
            await opening?.value
            if let shelf = await store.shelf(for: owner) { show(shelf, of: owner) }
            if !hasReadCopies { hasReadCopies = true }
            await resumeDownloads(of: owner)
        }
        Task(priority: .utility) {
            await opening?.value
            await Self.checkLettering(in: store, of: owner)
        }
    }

    /// A copy says whether some of its lettering needs a connection. One from before the app drew balloons itself says
    /// so for every comic that has them; what is kept of the comic tells what it needs now.
    private nonisolated static func checkLettering(in store: OfflineStore, of owner: OfflineOwner) async {
        for copy in await store.shelf(for: owner)?.copies.values.filter(\.lettersOnline) ?? [] {
            guard let address = DreamStreamHosts.publicComicLink(copy.slug),
                  let link = PublishedComicLink(address.absoluteString),
                  let data = await store.publication(of: copy.slug, for: owner),
                  let book = try? PublishedBook(data: data, for: link), !book.needsWebRenderer,
                  let snapshot = PublishedCopy.make(of: book, from: data, for: link) else { continue }
            await store.check(snapshot, madeFrom: data, for: owner)
        }
    }

    /// Everything that reads or keeps goes through here first.
    func access() async -> OfflineAccess {
        start()
        var opened: Task<Void, Never>?
        // Somebody may sign in or out meanwhile.
        while opened != opening {
            opened = opening
            await opened?.value
        }
        return OfflineAccess(store: store, owner: owner, isOffline: connection == .none)
    }

    private func watchAccount() {
        withObservationTracking {
            _ = AccountSession.shared.phase
            _ = AccountSession.shared.user
        } onChange: {
            Task { @MainActor in OfflineLibrary.shared.accountChanged() }
        }
    }

    /// Signing out, deleting the account and signing in as somebody else all end here: the store deletes what the
    /// account before had kept.
    private func accountChanged() {
        watchAccount()
        let next = Self.currentOwner
        guard next != owner else { return }
        owner = next
        shelf = OfflineShelf()
        pending = [:]
        attempts = [:]
        outOfRoom = []
        knowsDownloads = false
        HeldComics.shared.forgetAll()
        fetcher?.stop(nil)
        openShelf()
        if hasConnection { checkCopies() }
    }

    private func show(_ shelf: OfflineShelf, of owner: OfflineOwner) {
        guard owner == self.owner, shelf.revision > self.shelf.revision else { return }
        self.shelf = shelf
    }

    private func watchConnection() {
        #if DEBUG && targetEnvironment(simulator)
        // A UI test's network is a script, whatever the simulator's own is.
        if DebugLaunchRoute.isUITestLaunch {
            if ProcessInfo.processInfo.environment["COMIC_UI_TEST_NETWORK"] == "none" { connection = .none }
            knowsConnection = true
            return
        }
        #endif
        monitor.pathUpdateHandler = { path in
            let connection: OfflineConnection = path.status == .unsatisfied ? .none
                : path.isExpensive ? .metered : .free
            Task { @MainActor in OfflineLibrary.shared.connectionChanged(to: connection) }
        }
        monitor.start(queue: DispatchQueue(label: "ai.dreamstreamstudio.comicstudio.offline.connection"))
    }

    private func connectionChanged(to next: OfflineConnection) {
        if connection != next { connection = next }
        if !knowsConnection { knowsConnection = true }
        let isBack = next != .none && !hasConnection
        hasConnection = next != .none
        if isBack { checkCopies() }
    }

    /// Whether every comic with a copy is still published, asked once when the app opens and when the connection comes
    /// back, one comic after the other (EXPERIENCE § 5.11). Without it the copy of a comic that was withdrawn would stay
    /// for as long as nobody opens that comic.
    private func checkCopies() {
        checking?.cancel()
        checking = Task(priority: .utility) {
            let access = await access()
            guard let shelf = await store.shelf(for: access.owner) else { return }
            for slug in shelf.copies.keys.sorted() {
                guard !Task.isCancelled, hasConnection, owner == access.owner else { return }
                guard let address = DreamStreamHosts.publicComicLink(slug),
                      let link = PublishedComicLink(address.absoluteString) else { continue }
                _ = await settle(await network.answer(link), for: slug, access, isOpened: false)
            }
        }
    }

    // MARK: What the screens show

    private var permission: OfflinePermission { OfflinePermission(connection: connection, wifiOnly: wifiOnly) }

    func state(of slug: String) -> OfflineState {
        shelf.state(of: slug, download: pending[slug] == nil ? nil : permission)
    }

    func isDownloading(_ slug: String) -> Bool { pending[slug] != nil }

    /// The control on the comic's own page.
    func control(for slug: String, isChecking: Bool) -> OfflineControlFace {
        OfflineControlFace(state(of: slug), bytes: shelf[slug]?.bytes ?? 0, isChecking: isChecking,
                           isOffline: connection == .none, isOutOfRoom: outOfRoom.contains(slug),
                           device: OnDeviceWords.deviceName)
    }

    /// What there is to say about the comic without a connection; nil with one, and when all of it is here.
    func offlineLine(of slug: String) -> String? {
        connection == .none ? OfflineWords.offlineLine(shelf[slug], device: OnDeviceWords.deviceName) : nil
    }

    /// "3 comics, 120 MB", for the Account sheet.
    var summary: String? { OfflineWords.summary(shelf) }

    /// The copies are an account's, so they go when it signs out.
    var isAccount: Bool { Self.currentOwner != .reader }

    /// What signing out takes along, for the question before it.
    var signOutNote: String? { OfflineWords.signOutNote(shelf, device: OnDeviceWords.deviceName) }

    // MARK: What an answer means for a copy

    /// Carries out what the server's answer means for the copy. True when it was removed because the comic is gone. A
    /// comic that was not opened only loses what it no longer shows.
    func settle(_ answer: PublishedAnswer, for slug: String, _ access: OfflineAccess, isOpened: Bool = true) async -> Bool {
        switch answer.verdict {
        case .listed:
            guard let copy = answer.copy else { return false }
            let isRenewed = isOpened ? await access.store.offer(copy, for: access.owner)
                : await access.store.check(copy, for: access.owner)
            if isRenewed { renewal = Change(slug: slug) }
            return false
        case .unlisted:
            // It still opens from its link, but the Library does not have it any more.
            await removeCopy(of: slug, access)
            // As in the reader, which does keep the place in a public comic from before there were ratings.
            if case .success(let book) = answer.book, book.isUnlisted { LibraryStore.shared.forgetPlace(in: slug) }
            return false
        case .gone:
            LibraryStore.shared.forgetPlace(in: slug)
            guard await removeCopy(of: slug, access) else { return false }
            withdrawal = Change(slug: slug, instead: answer.instead)
            return true
        case .unknown:
            return false
        }
    }

    /// True when there was a copy.
    @discardableResult
    private func removeCopy(of slug: String, _ access: OfflineAccess) async -> Bool {
        if access.owner == owner { endDownload(of: slug) }
        return await access.store.remove(slug, for: access.owner)
    }

    // MARK: Keep offline

    /// Asks the server for the comic and for the size of what is still missing. Nothing is downloaded yet.
    func offer(_ slug: String) async -> Offer { await offer(slug, isOpened: true) }

    /// The same for several comics, in their order: a few at a time, each with the time a single one has.
    func offers(for slugs: [String]) async -> [Offer] {
        await withTaskGroup(of: (Int, Offer).self) { group in
            var rest = Array(slugs.enumerated())[...]
            func ask(_ next: (offset: Int, element: String)) {
                group.addTask { (next.offset, await self.offer(next.element, isOpened: false)) }
            }
            for next in rest.prefix(3) { ask(next) }
            rest = rest.dropFirst(3)
            var offers = [Offer?](repeating: nil, count: slugs.count)
            while let (place, offer) = await group.next() {
                offers[place] = offer
                if !Task.isCancelled, let next = rest.popFirst() { ask(next) }
            }
            return offers.map { $0 ?? .refused(.noAnswer) }
        }
    }

    private func offer(_ slug: String, isOpened: Bool) async -> Offer {
        let access = await access()
        switch permission {
        case .needsConnection: return .refused(.needsConnection)
        case .needsWiFi: return .refused(.needsWiFi)
        case .allowed: break
        }
        guard let address = DreamStreamHosts.publicComicLink(slug),
              let link = PublishedComicLink(address.absoluteString) else { return .refused(.notInLibrary) }
        let answer = await network.answer(link)
        _ = await settle(answer, for: slug, access, isOpened: isOpened)
        guard let copy = answer.copy else {
            switch answer.verdict {
            case .gone: return .refused(.gone)
            case .unlisted: return .refused(.notInLibrary)
            case .listed, .unknown: return .refused(connection == .none ? .needsConnection : .noAnswer)
            }
        }
        let missing = await access.store.missing(from: copy.files, for: access.owner)
        return .ready(copy, bytes: await size(of: missing))
    }

    /// The size of all of `urls`, or nil when the server did not give every one of them in time.
    private func size(of urls: [URL]) async -> Int? {
        guard !urls.isEmpty else { return 0 }
        let network = network
        let measuring = Task { () -> Int? in
            await withTaskGroup(of: Int?.self) { group -> Int? in
                var rest = urls[...]
                for url in rest.prefix(8) { group.addTask { await network.size(url) } }
                rest = rest.dropFirst(8)
                var total = 0
                while let size = await group.next() {
                    guard let size else {
                        group.cancelAll()
                        return nil
                    }
                    total += size
                    if let url = rest.popFirst() { group.addTask { await network.size(url) } }
                }
                return total
            }
        }
        let size = await FirstAnswer<Int??>.value(of: measuring, within: 6)
        measuring.cancel()
        return size ?? nil
    }

    /// The person's yes. What is missing starts to download, and goes on when they leave the screen or the app.
    func keep(_ snapshot: OfflineSnapshot) async -> OfflineWords.Notice? {
        let access = await access()
        guard let missing = await access.store.ask(snapshot, for: access.owner) else { return .noRoom }
        outOfRoom.remove(snapshot.slug)
        fetch(missing, of: snapshot.slug)
        return nil
    }

    /// The person's yes to several. Every comic is written down and all their files are handed to the system at once, in
    /// the order of the series: none of them has to wait for the app to come back.
    func keep(_ snapshots: [OfflineSnapshot], as batch: OfflineBatch, in window: PresentationStack?) async -> OfflineWords.Notice? {
        let access = await access()
        starting.insert(batch.id)
        defer { starting.remove(batch.id) }
        askers[batch.id] = Window(screens: window)
        let asked = await access.store.ask(snapshots, as: batch, for: access.owner)
        guard access.owner == owner else { return nil }
        for (slug, missing) in asked {
            outOfRoom.remove(slug)
            fetch(missing, of: slug)
        }
        return asked.count < snapshots.count ? .noRoom : nil
    }

    /// Stops the download. The pages the person has read stay, like those of any comic they read.
    func stop(_ slug: String) async {
        endDownload(of: slug)
        await store.leaveBatches(slug, for: owner)
        await store.stopAsking(slug, for: owner)
    }

    func remove(_ slug: String) async {
        endDownload(of: slug)
        await store.leaveBatches(slug, for: owner)
        await store.remove(slug, for: owner)
    }

    // MARK: A whole series

    /// Something of the series the person asked for as a whole is still to come.
    func isKeepingAll(of series: String) -> Bool {
        starting.contains(series) || shelf.batches[series]?.comics.contains(where: isDownloading) == true
    }

    /// Stops what is still to come. What has come stays, also of a comic that is not whole.
    func stopKeeping(allOf series: String) async {
        guard let batch = shelf.batches[series] else { return }
        let running = batch.comics.filter(isDownloading)
        for slug in running { endDownload(of: slug) }
        _ = await store.end(series, for: owner)
        askers[series] = nil
        for slug in running where (shelf[slug]?.keptFileCount ?? 0) == 0 { await store.stopAsking(slug, for: owner) }
    }

    /// A series of which nothing more comes, and nobody has said so yet.
    var endedBatch: OfflineBatch? {
        guard knowsDownloads else { return nil }
        return shelf.batches.values
            .filter { !starting.contains($0.id) && !$0.comics.contains(where: isDownloading) }
            .min { $0.id < $1.id }
    }

    /// Whether a screen in this window says it. The window it was asked for in goes first, as long as somebody sees it.
    func isTold(_ batch: OfflineBatch, in window: PresentationStack?) -> Bool {
        guard let asker = askers[batch.id]?.screens, asker !== window else { return true }
        return asker.window?.windowScene?.activationState != .foregroundActive
    }

    /// What there is to say, for the one screen that asks first.
    func end(_ batch: OfflineBatch) async -> String? {
        let isOutOfRoom = batch.comics.contains(where: outOfRoom.contains)
        guard let result = await store.end(batch.id, for: owner) else { return nil }
        askers[batch.id] = nil
        return result.note(isOutOfRoom: isOutOfRoom, device: OnDeviceWords.deviceName)
    }

    func removeAll() async {
        pending = [:]
        attempts = [:]
        outOfRoom = []
        fetcher?.stop(nil)
        await store.removeAll(for: owner)
    }

    // MARK: Settings

    func setWiFiOnly(_ isOn: Bool) {
        guard isOn != wifiOnly else { return }
        wifiOnly = isOn
        UserDefaults.standard.set(isOn, forKey: Self.wifiOnlyKey)
        // What is running goes on as the switch now says.
        for (slug, urls) in pending {
            fetcher?.stop(slug)
            download(Array(urls), of: slug)
        }
    }

    func setLimit(_ next: OfflineLimit) {
        guard next != limit else { return }
        limit = next
        UserDefaults.standard.set(next.rawValue, forKey: Self.limitKey)
        Task { await store.setLimit(next.bytes) }
    }

    // MARK: Downloads

    /// What the person has just said yes to. Two windows can ask the same: what is on its way comes once.
    private func fetch(_ missing: [URL], of slug: String) {
        let new = missing.filter { pending[slug]?.contains($0) != true }
        if !new.isEmpty { download(new, of: slug) }
    }

    private func download(_ urls: [URL], of slug: String) {
        guard let folder = owner.folder, let fetcher = readyFetcher() else { return }
        pending[slug, default: []].formUnion(urls)
        fetcher.begin(urls, for: OfflineTicket(owner: folder, slug: slug), allowsMetered: !wifiOnly)
    }

    private func endDownload(of slug: String) {
        outOfRoom.remove(slug)
        guard let urls = pending.removeValue(forKey: slug) else { return }
        for url in urls { attempts[url] = nil }
        fetcher?.stop(slug)
    }

    private func readyFetcher() -> (any OfflineFetching)? {
        if let fetcher { return fetcher }
        guard let arriving = store.arriving else { return nil }
        let report: OfflineReport = { ticket, url, outcome in
            Task { @MainActor in await OfflineLibrary.shared.fetched(url, for: ticket, outcome) }
        }
        #if DEBUG && targetEnvironment(simulator)
        if DebugLaunchRoute.isUITestLaunch {
            let scripted = ScriptedDownloads(network: network, arriving: arriving, report: report)
            fetcher = scripted
            return scripted
        }
        #endif
        let downloads = OfflineDownloads(arriving: arriving, report: report)
        fetcher = downloads
        return downloads
    }

    /// A download that went on while the app was closed is shown again. Without one nothing starts by itself.
    private func resumeDownloads(of owner: OfflineOwner) async {
        defer { if self.owner == owner { takesIn() } }
        guard let folder = owner.folder, let shelf = await store.shelf(for: owner),
              shelf.asked.contains(where: { !$0.isWhole }), let fetcher = readyFetcher() else { return }
        var missing: [String: Set<URL>] = [:]
        for copy in shelf.asked { missing[copy.slug] = Set(await store.missing(of: copy.slug, for: owner)) }
        let running = await fetcher.running()
        // Nothing may come between the answer and this: a download that ended meanwhile would be waited for in vain.
        guard self.owner == owner else { return }
        for (ticket, url) in running where ticket.owner == folder && missing[ticket.slug]?.contains(url) == true {
            pending[ticket.slug, default: []].insert(url)
        }
    }

    /// The files that came while the app was closed arrive one after the other in its first moments. Until a moment after
    /// the last one nobody can say what is missing.
    private func takesIn() {
        takingIn?.cancel()
        takingIn = Task {
            guard (try? await Task.sleep(for: .seconds(3))) != nil else { return }
            knowsDownloads = true
        }
    }

    private func fetched(_ url: URL, for ticket: OfflineTicket, _ outcome: OfflineOutcome) async {
        if !knowsDownloads { takesIn() }
        let owner = owner
        guard ticket.owner == owner.folder else {
            if case .arrived(let file) = outcome { try? FileManager.default.removeItem(at: file) }
            return
        }
        switch outcome {
        case .arrived(let file):
            switch await store.bring(file, at: url, of: ticket.slug, for: owner) {
            case .kept, .dropped: finish(url, of: ticket.slug)
            case .unusable: tryAgain(url, of: ticket.slug)
            case .noRoom: await makeRoom(for: url, of: ticket.slug)
            }
        case .failed:
            tryAgain(url, of: ticket.slug)
        case .noRoom:
            await makeRoom(for: url, of: ticket.slug)
        case .ended:
            finish(url, of: ticket.slug)
        }
    }

    /// Nothing more comes for `url`. With the last one the download is over: the comic is kept, or it stays unfinished
    /// until the person asks again.
    private func finish(_ url: URL, of slug: String) {
        attempts[url] = nil
        guard pending[slug]?.remove(url) != nil, pending[slug]?.isEmpty == true else { return }
        pending[slug] = nil
    }

    private func tryAgain(_ url: URL, of slug: String) {
        guard pending[slug]?.contains(url) == true else { return }
        let attempt = attempts[url, default: 0] + 1
        guard attempt < Self.attemptLimit else {
            finish(url, of: slug)
            return
        }
        attempts[url] = attempt
        Task {
            try? await Task.sleep(for: .seconds(2 * attempt))
            if pending[slug]?.contains(url) == true { download([url], of: slug) }
        }
    }

    /// Pages that were only fetched ahead go before something the person asked for has to stop.
    private func makeRoom(for url: URL, of slug: String) async {
        if await store.dropAhead(for: owner) { tryAgain(url, of: slug) } else { stopForRoom(slug) }
    }

    private func stopForRoom(_ slug: String) {
        guard pending[slug] != nil else { return }
        endDownload(of: slug)
        outOfRoom.insert(slug)
    }
}
