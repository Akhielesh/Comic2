import Foundation
import Observation
import SwiftUI
import UIKit

/// Whom the person has blocked (EXPERIENCE § 4.4), as their account says it, with a copy on this device for reading
/// offline. Every window reads the same list, so a creator blocked in one leaves the others at once. It is read after a
/// sign-in, after each block and with the Library's own refresh, never on a timer.
@MainActor
@Observable
final class BlockedCreatorsStore {
    static let shared = BlockedCreatorsStore()

    private(set) var blocking: CreatorBlocking
    /// The list could not be read, for a page that has none to show.
    private(set) var hasFailed = false

    @ObservationIgnored private var person: String?
    /// Goes up when somebody signs in or out: an answer to an earlier question is then nobody's.
    @ObservationIgnored private var visit = 0
    /// Goes up when a change starts and when it ends: a list read meanwhile may be from before it.
    @ObservationIgnored private var changes = 0
    @ObservationIgnored private var reading: Task<Void, Never>?
    @ObservationIgnored private var changing: Task<Void, Never>?
    /// Signed out, the server has said since the launch whether it can block.
    @ObservationIgnored private var hasAskedSignedOut = false
    @ObservationIgnored private let folder: URL?
    @ObservationIgnored private let file: BlockedCreatorsFile?
    /// Nil in a UI test, which starts with nothing known.
    @ObservationIgnored private let defaults: UserDefaults?
    /// What the server can do is not the person's, and stays when they sign out.
    private static let offeredKey = "ComicStudio.offersBlocking"

    private init() {
        let person = AccountSession.shared.user?.id
        let folder = Self.home
        let file = folder.map { BlockedCreatorsFile(folder: $0) }
        var defaults: UserDefaults? = .standard
        #if DEBUG && targetEnvironment(simulator)
        if DebugLaunchRoute.isUITestLaunch { defaults = nil }
        #endif
        self.person = person
        self.folder = folder
        self.file = file
        self.defaults = defaults
        blocking = CreatorBlocking(isOffered: defaults?.bool(forKey: Self.offeredKey) ?? false,
                                   list: person.flatMap { file?.read(for: $0) })
    }

    private static var home: URL? {
        #if DEBUG && targetEnvironment(simulator)
        // Each UI test launch starts with what its own scenario answers.
        if DebugLaunchRoute.isUITestLaunch {
            return FileManager.default.temporaryDirectory
                .appendingPathComponent("ComicStudio-Blocked-" + UUID().uuidString, isDirectory: true)
        }
        #endif
        // Not in the caches: without the copy a blocked creator's comics would be back offline.
        return FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
            .appendingPathComponent("ComicStudio-Blocked", isDirectory: true)
    }

    /// What a comic's menu offers about its creator; nil where nothing can be done.
    func offer(for slug: String) -> BlockOffer? {
        guard blocking.isOffered else { return nil }
        let isOwn = MyComicsStore.shared.comics?.contains { $0.slug == slug } == true
        return blocking.offer(for: slug, isSignedIn: AccountSession.shared.phase == .signedIn, isOwn: isOwn)
    }

    // MARK: Whose it is

    /// Somebody is signed in, from the launch on or since a moment ago: their list, and nobody else's.
    func open() {
        guard let id = AccountSession.shared.user?.id else { return forget() }
        guard id != person else { return }
        belong(to: id)
        refresh()
    }

    func signedIn() {
        open()
        refresh()
    }

    /// Signing out: whom they blocked does not stay on the device.
    func forget() {
        belong(to: nil)
        file?.wipe()
    }

    private func belong(to id: String?) {
        // What is still on its way ends by itself, and its answer is dropped.
        visit += 1
        reading = nil
        changing = nil
        hasFailed = false
        person = id
        let list = id.flatMap { file?.read(for: $0) }
        let next = CreatorBlocking(isOffered: blocking.isOffered, list: list)
        if next != blocking { blocking = next }
    }

    // MARK: Reading

    /// Nobody waits for it.
    func refresh() {
        Task { await read() }
    }

    /// One read serves everybody who wants one now.
    func read() async {
        if let reading { return await reading.value }
        // The page that has nothing to show waits for this answer, not for the last one.
        if hasFailed { hasFailed = false }
        let visit = visit
        let task = Task {
            if let person { await readList(of: person) } else { await askWhetherOffered() }
            if visit == self.visit { reading = nil }
        }
        reading = task
        await task.value
    }

    private func readList(of person: String) async {
        let visit = visit, before = changes
        var answer: Result<BlockedCreators, any Error>
        do {
            answer = .success(try await AccountSession.shared.api.blockedCreators(of: person))
        } catch {
            answer = .failure(error)
        }
        // Signed out, or somebody else, meanwhile: this answer is not theirs. After a change there is a newer one.
        guard visit == self.visit, before == changes else { return }
        var next = blocking
        switch answer {
        case .success(let list):
            next.took(list)
            hasFailed = false
        case .failure(let error):
            next.missed(error)
            hasFailed = true
        }
        keep(next)
        if case .failure(let error) = answer, error is AccountKeeper.Ending {
            await AccountSession.shared.sessionMayHaveEnded()
        }
    }

    private func askWhetherOffered() async {
        guard !hasAskedSignedOut else { return }
        let visit = visit
        guard let isOffered = try? await CreatorBlocking.isOffered(over: AppTransport.shared) else { return }
        hasAskedSignedOut = true
        guard visit == self.visit else { return }
        var next = blocking
        next.learned(isOffered: isOffered)
        keep(next)
    }

    // MARK: Changing

    /// Blocks or unblocks, one after the other. Until the account has said that it is done, nothing changes here. Nil when
    /// whoever asked has signed out meanwhile: it is never done for the next person, nor told to them.
    func change(_ wish: BlockWish) async -> BlockOutcome? {
        let visit = visit
        while let changing { await changing.value }
        guard let person, visit == self.visit else { return nil }
        guard !NetworkStatus.shared.isOffline else { return .needsConnection }
        var outcome: BlockOutcome?
        var hasEnded = false
        changes += 1
        let task = Task {
            let answer = try? await AccountSession.shared.api.change(wish, in: blocking, for: person)
            guard visit == self.visit else { return }
            changing = nil
            changes += 1
            // It throws only when the session is over.
            guard let answer else {
                outcome = .failed
                hasEnded = true
                return
            }
            outcome = answer.outcome
            keep(answer.blocking)
            // A read that this change outdated has said nothing to a page that waits for it.
            if blocking.list == nil { hasFailed = true }
        }
        changing = task
        await task.value
        if hasEnded { await AccountSession.shared.sessionMayHaveEnded() }
        return outcome
    }

    private func keep(_ next: CreatorBlocking) {
        guard next != blocking else { return }
        let arrived = next.ids.subtracting(blocking.ids)
        withAnimation(UIAccessibility.isReduceMotionEnabled ? nil : .default) { blocking = next }
        for slug in arrived { HeldComics.shared.forget(slug) }
        defaults?.set(next.isOffered, forKey: Self.offeredKey)
        guard let person, let file, let list = next.list else { return }
        file.write(list, for: person)
        // The account has it, so a backup need not.
        guard var folder else { return }
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? folder.setResourceValues(values)
    }
}
