import AppIntents
import CoreSpotlight
import SwiftUI

/// The comics the system can find (EXPERIENCE § 2.9): in Spotlight, and by name in Siri and Shortcuts. It follows what
/// the app has on this device, and never asks the network. `Kit/Spotlight` decides what can be found, what an entry
/// says, and what an app that was closed half-way still has to take back.
@MainActor
final class ComicFinder {
    static let shared = ComicFinder()

    /// The first screen comes first.
    private static let settling: TimeInterval = 3
    /// Changes come in groups; one round answers them all.
    private static let pause: TimeInterval = 1
    /// Spotlight can be busy. After these it waits for the next change, or the next launch.
    private static let retries: [TimeInterval] = [5, 30]

    private var hasStarted = false
    /// Nil where the system has no index, and until the start.
    private var keeper: SpotlightKeeper?
    private var round: Task<Void, Never>?
    /// Whose comics the last whole round was for; the outer nil before the first.
    private var personServed: String??
    private var namesGiven: [FindableComic]?
    /// The moment the system gives the app after it was left.
    private var timeToFinish = UIBackgroundTaskIdentifier.invalid

    private init() {}

    /// The app's own window is there. Calling it again changes nothing.
    func start() {
        guard !hasStarted else { return }
        hasStarted = true
        #if DEBUG && targetEnvironment(simulator)
        // A UI test's invented comics never reach the simulator's Spotlight.
        if DebugLaunchRoute.isUITestLaunch { return }
        #endif
        Task {
            try? await Task.sleep(for: .seconds(Self.settling))
            openIndex()
            somethingChanged()
            _ = NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil,
                                                       queue: .main) { _ in
                MainActor.assumeIsolated { ComicFinder.shared.left() }
            }
        }
    }

    private func openIndex() {
        guard CSSearchableIndex.isIndexingAvailable(),
              let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else { return }
        let file = SpotlightLedgerFile(folder: caches.appendingPathComponent("ComicStudio-Spotlight", isDirectory: true))
        let index = SpotlightIndex {
            file.askToStartAgain()
            Task { @MainActor in ComicFinder.shared.bring(after: Self.pause, isUrgent: false) }
        }
        keeper = SpotlightKeeper(index: index, file: file) { await FoundComicCover.data(for: $0) }
    }

    // MARK: Following the app

    private func follow() {
        withObservationTracking {
            _ = LibraryStore.shared.catalog
            _ = LibraryStore.shared.reading
            _ = LibraryStore.shared.forgottenRound
            _ = MyComicsStore.shared.comics
            _ = AccountSession.shared.isRead
            _ = AccountSession.shared.phase
            _ = AccountSession.shared.user
        } onChange: {
            Task { @MainActor in ComicFinder.shared.somethingChanged() }
        }
    }

    private func somethingChanged() {
        // Before following, or reading the kept list would count as the next change.
        openOwnList()
        follow()
        guard let served = personServed else { return bring(after: 0, isUrgent: false) }
        // Whoever signed out takes their comics along at once.
        let isSomebodyElse = served != Self.person?.id
        bring(after: isSomebodyElse ? 0 : Self.pause, isUrgent: isSomebodyElse)
    }

    /// Covers reach this device after their comics did. Nobody looks into Spotlight before the app is left, so that is
    /// when the late ones follow.
    private func left() {
        guard keeper != nil else { return }
        if timeToFinish == .invalid {
            timeToFinish = UIApplication.shared.beginBackgroundTask(withName: "Spotlight") { ComicFinder.shared.finish() }
        }
        bring(after: 0, isUrgent: true)
    }

    private func finish() {
        guard timeToFinish != .invalid else { return }
        UIApplication.shared.endBackgroundTask(timeToFinish)
        timeToFinish = .invalid
    }

    /// Starts a round, in place of the one under way: the newest state is the one that counts.
    private func bring(after pause: TimeInterval, isUrgent: Bool) {
        let before = round
        before?.cancel()
        round = Task(priority: isUrgent ? .userInitiated : .utility) {
            await before?.value
            for wait in [pause] + Self.retries {
                guard (try? await Task.sleep(for: .seconds(wait))) != nil else { return }
                let isDone = await isDone()
                // Then a newer round goes on in the same moment.
                guard !Task.isCancelled else { return }
                finish()
                if isDone { return }
            }
        }
    }

    private func isDone() async -> Bool {
        // Not known yet is not signed out: nothing leaves for it. Reading the session is a change that comes back here.
        guard AccountSession.shared.isRead else { return true }
        let known = known()
        let comics = await known.findable()
        guard !Task.isCancelled else { return false }
        // Siri keeps the names it was given until it is told that they changed.
        let names = comics.suggested()
        if names != namesGiven {
            namesGiven = names
            await Self.offerNames()
        }
        let wish = SpotlightKeeper.Wish(comics: comics.all, person: known.person, knowsOwn: known.own != nil)
        if let keeper, await !keeper.bring(wish) { return false }
        personServed = .some(known.person)
        return true
    }

    nonisolated private static func offerNames() async {
        ComicStudioShortcuts.updateAppShortcutParameters()
    }

    // MARK: What the app has

    /// What the comics are made from, taken in one moment.
    private struct Known: Sendable {
        let catalog: LibraryCatalog
        let reading: ReadingLog
        let own: [MyComic]?
        let person: String?

        nonisolated func findable() async -> FindableComics {
            FindableComics(catalog: catalog, reading: reading, readHere: LibraryStore.readHere, own: own, now: Date())
        }
    }

    private static var person: AccountUser? {
        AccountSession.shared.phase == .signedIn ? AccountSession.shared.user : nil
    }

    /// Their list as it was kept on this device, when My comics has not been open yet.
    private func openOwnList() {
        if let person = Self.person { MyComicsStore.shared.open(for: person) }
    }

    private func known() -> Known {
        let person = Self.person
        openOwnList()
        return Known(catalog: LibraryStore.shared.catalog, reading: LibraryStore.shared.reading,
                     own: person == nil ? nil : MyComicsStore.shared.comics, person: person?.id)
    }

    /// What Siri and Shortcuts may choose from now.
    func findable() async -> FindableComics {
        await known().findable()
    }
}

/// The small copy of a cover that the system shows. Only a cover this device already has.
enum FoundComicCover {
    private static let longEdge: CGFloat = 360

    static func data(for comic: FindableComic) async -> Data? {
        let image: UIImage?
        switch comic.cover {
        case .original(let slug, let url)?:
            image = await CoverImageLoader.kept(asset: "Cover-" + slug, url: url, pixels: Int(longEdge))
        case .published(let url)?:
            image = await CoverImageLoader.kept(asset: nil, url: url, pixels: Int(longEdge))
        case .own(let path)?:
            image = await MyComicsStore.shared.keptCover(at: path).flatMap { UIImage(data: $0) }
        case nil:
            image = nil
        }
        return image.flatMap(small)?.jpegData(compressionQuality: 0.8)
    }

    private static func small(_ image: UIImage) -> UIImage? {
        let size = image.size
        let scale = longEdge / max(size.width, size.height, 1)
        guard scale < 1 else { return image }
        return image.preparingThumbnail(of: CGSize(width: size.width * scale, height: size.height * scale))
    }
}

extension View {
    /// A comic the person chose in Spotlight's results.
    func onOpenFoundComic(_ open: @escaping (FoundComic) -> Void) -> some View {
        onContinueUserActivity(CSSearchableItemActionType) { activity in
            guard let id = activity.userInfo?[CSSearchableItemActivityIdentifier] as? String,
                  let comic = FoundComic(id: id) else { return }
            open(comic)
        }
    }
}
