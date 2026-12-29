import Foundation
import Observation
import UIKit

/// Sync my reading progress (EXPERIENCE § 4.4): the places in the person's account, on this device, and the pages on
/// their way there. `ReadingSync` decides what goes when; this store asks, keeps the copy, and gives the app the time it
/// needs when the person leaves. Everything here belongs to whoever is signed in and goes with them. The places this
/// device keeps by itself are the reader's own (`ReadingPlaceStore`) and stay.
@MainActor
@Observable
final class ReadingSyncStore {
    static let shared = ReadingSyncStore()

    private var sync: ReadingSync
    /// The account is being asked whether syncing is on, or told to change it.
    private(set) var isAsking = false

    @ObservationIgnored private var person: String?
    /// Goes up when somebody signs in or out: an answer to an earlier question is then nobody's.
    @ObservationIgnored private var visit = 0
    @ObservationIgnored private var asking: Task<Void, Never>?
    @ObservationIgnored private var saves: [String: Task<Void, Never>] = [:]
    /// The pages that have just been turned to.
    @ObservationIgnored private var resting: [String: Task<Void, Never>] = [:]
    @ObservationIgnored private var timeToFinish = UIBackgroundTaskIdentifier.invalid
    @ObservationIgnored private let folder: URL?
    @ObservationIgnored private let file: SyncedReadingFile?
    @ObservationIgnored private let started = Date()
    /// The first screen comes first.
    private static let settling: TimeInterval = 2

    private init() {
        let person = AccountSession.shared.user?.id
        let folder = Self.home
        let file = folder.map { SyncedReadingFile(folder: $0) }
        self.folder = folder
        self.file = file
        self.person = person
        sync = person.flatMap { file?.read(for: $0) } ?? ReadingSync()
        follow(UIApplication.didEnterBackgroundNotification) { $0.left() }
        follow(UIApplication.willEnterForegroundNotification) { $0.comeBack() }
    }

    private static var home: URL? {
        #if DEBUG && targetEnvironment(simulator)
        // Each UI test launch starts with what its own scenario answers.
        if DebugLaunchRoute.isUITestLaunch {
            return FileManager.default.temporaryDirectory
                .appendingPathComponent("ComicStudio-ReadingSync-" + UUID().uuidString, isDirectory: true)
        }
        #endif
        // Not in the caches: without the copy nobody here would know that syncing is on.
        return FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
            .appendingPathComponent("ComicStudio-ReadingSync", isDirectory: true)
    }

    private func follow(_ name: Notification.Name, _ act: @escaping @MainActor @Sendable (ReadingSyncStore) -> Void) {
        _ = NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated {
                if let self { act(self) }
            }
        }
    }

    // MARK: What is known

    /// As the account last said it.
    var isOn: Bool { sync.isOn }

    var places: [SyncedPlace] { sync.reading?.places(now: Date()) ?? [] }

    func place(in comic: String) -> SyncedPlace? {
        places.first { $0.comic == comic }
    }

    // MARK: Whose they are

    /// Somebody is signed in, from the launch on or since a moment ago: their copy, and nobody else's.
    func open() {
        guard let id = AccountSession.shared.user?.id else { return forget() }
        guard id != person else { return }
        reset()
        person = id
        sync = file?.read(for: id) ?? ReadingSync()
        LibraryStore.shared.takeAccountPlaces()
    }

    func signedIn() {
        open()
        refresh(.signIn)
    }

    /// Signing out: nothing of the account's places stays on the device.
    func forget() {
        let hadPlaces = sync.reading != nil
        reset()
        person = nil
        file?.wipe()
        if hadPlaces { LibraryStore.shared.takeAccountPlaces() }
    }

    private func reset() {
        // What is still on its way ends by itself, and its answer is dropped. It is not cancelled: one of them may be
        // what found out that the session is over, and that has more to clear.
        visit += 1
        asking = nil
        isAsking = false
        saves = [:]
        for task in resting.values { task.cancel() }
        resting = [:]
        sync = ReadingSync()
        finishIfDone()
    }

    /// The comic is gone, or is not public any more.
    func forget(_ comic: String) {
        guard isOn else { return }
        letRest(comic)
        sync.forget(comic)
        placesChanged()
    }

    private func placesChanged() {
        if let person, let file {
            file.write(sync, for: person)
            keepOutOfBackups()
        }
        // With the reader's own pages: the one just saved may be open in another window, and new to the Library.
        LibraryStore.shared.noteReading()
    }

    /// The account has them, so a backup need not.
    private func keepOutOfBackups() {
        guard var folder else { return }
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? folder.setResourceValues(values)
    }

    // MARK: Asking the account

    /// Reads the account's places again if there is a reason to. Nobody waits for it.
    func refresh(_ moment: ReadingSyncMoment) {
        Task { await read(moment) }
    }

    private func read(_ moment: ReadingSyncMoment) async {
        if moment == .comingBack {
            let early = Self.settling - Date().timeIntervalSince(started)
            if early > 0 { try? await Task.sleep(for: .seconds(early)) }
        }
        // A refused page waits for the answer, if only for the one that there is none.
        guard person != nil, sync.isDue(moment, now: Date()), moment == .refused || !NetworkStatus.shared.isOffline
        else { return }
        // One read serves everybody who wants one now.
        if let asking { return await asking.value }
        await alone { _ = await self.ask(.get) }
    }

    /// Turns syncing on or off, or clears what the account has. False when the account did not say that it was done.
    func change(_ action: ReadingSyncAction) async -> Bool {
        var isDone = false
        await alone {
            // Changed on another device meanwhile: asked once more, now that this one knows.
            for _ in 0..<2 where !isDone {
                guard let answer = await self.ask(action) else { return }
                isDone = action.isDone(in: answer)
            }
        }
        return isDone
    }

    /// One question at a time.
    private func alone(_ work: @escaping @MainActor () async -> Void) async {
        let visit = visit
        while let asking { await asking.value }
        // What somebody asked for is never done for the next person.
        guard person != nil, visit == self.visit else { return }
        isAsking = true
        let task = Task {
            await work()
            guard visit == self.visit else { return }
            asking = nil
            isAsking = false
        }
        asking = task
        await task.value
    }

    /// Nil when the account did not answer.
    private func ask(_ action: ReadingSyncAction) async -> SyncedReading? {
        guard let person else { return nil }
        let visit = visit
        sync.ask()
        while let save = saves.values.first { await save.value }
        guard visit == self.visit else { return nil }
        var answer: SyncedReading?
        var hasEnded = false
        do {
            answer = try await AccountSession.shared.api.readingSync(action, epoch: sync.reading?.epoch, for: person)
        } catch is AccountKeeper.Ending {
            hasEnded = true
        } catch {
            // What was known stays.
        }
        if hasEnded, visit == self.visit { await AccountSession.shared.sessionMayHaveEnded() }
        // Signed out, or somebody else, meanwhile: this answer is not theirs.
        guard visit == self.visit else { return nil }
        let next = sync.took(answer, now: Date())
        if answer != nil { placesChanged() }
        for save in next { send(save) }
        finishIfDone()
        return answer
    }

    // MARK: The pages

    /// The reader shows this page of a published comic. It goes to the account once the person stays on it.
    func turned(to page: Int, of lastPage: Int, in comic: String, at readAt: Date) {
        guard isOn else { return }
        letRest(comic)
        if sync.turned(to: page, of: lastPage, in: comic, at: readAt) { rest(in: comic) }
    }

    func pending(in comic: String) -> ReadingSync.Pending { sync.pending(in: comic) }

    /// The pages turned to since were not where the person is.
    func takeBack(in comic: String, to before: ReadingSync.Pending) {
        guard isOn else { return }
        letRest(comic)
        if sync.takeBack(in: comic, to: before) { rest(in: comic) }
    }

    private func rest(in comic: String) {
        resting[comic] = Task {
            try? await Task.sleep(for: .seconds(ReadingSync.rest))
            guard !Task.isCancelled else { return }
            resting[comic] = nil
            send(sync.rested(in: comic))
        }
    }

    /// The reader has closed the comic.
    func closed(_ comic: String) {
        guard isOn else { return }
        letRest(comic)
        send(sync.closed(comic))
    }

    /// Nothing is waited for in this comic any more.
    private func letRest(_ comic: String) {
        resting[comic]?.cancel()
        resting[comic] = nil
    }

    /// The person or the connection is back. What was read elsewhere meanwhile comes first; then the open comic's page
    /// goes, if it could not be saved before.
    func comeBack() {
        Task {
            await read(.comingBack)
            for save in sync.hurry() { send(save) }
        }
    }

    private func send(_ save: PlaceSave?) {
        guard let save, let person else { return }
        let visit = visit
        saves[save.comic] = Task {
            let answer = await Self.answer(to: save, for: person)
            guard visit == self.visit else { return }
            saves[save.comic] = nil
            let next = sync.answered(save, answer)
            if case .saved = answer { placesChanged() }
            send(next)
            if sync.isDue(.refused, now: Date()) { refresh(.refused) }
            finishIfDone()
        }
    }

    private static func answer(to save: PlaceSave, for person: String) async -> PlaceSave.Answer {
        guard !NetworkStatus.shared.isOffline else { return .unknown }
        do {
            return try await AccountSession.shared.api.savePlace(save, for: person)
        } catch is AccountKeeper.Ending {
            await AccountSession.shared.sessionMayHaveEnded()
        } catch {
            // Said to nobody: the next page tries again.
        }
        return .unknown
    }

    // MARK: Leaving the app

    /// The last pages go now, and the system is asked for the moment that takes.
    private func left() {
        for task in resting.values { task.cancel() }
        resting = [:]
        for save in sync.hurry() { send(save) }
        guard sync.isBusy, timeToFinish == .invalid else { return }
        timeToFinish = UIApplication.shared.beginBackgroundTask(withName: "Reading place") {
            ReadingSyncStore.shared.finish()
        }
    }

    private func finishIfDone() {
        if !sync.isBusy { finish() }
    }

    private func finish() {
        guard timeToFinish != .invalid else { return }
        UIApplication.shared.endBackgroundTask(timeToFinish)
        timeToFinish = .invalid
    }
}
