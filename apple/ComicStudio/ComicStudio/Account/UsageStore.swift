import Foundation
import Observation

/// The usage of the person signed in, for the Account sheet's row and the Usage page. It is read when one of them opens,
/// when the app comes back and when the person asks, never on a timer. It lives in memory only, and signing out or
/// somebody else signing in forgets it.
@MainActor
@Observable
final class UsageStore {
    static let shared = UsageStore()

    private(set) var isReading = false
    private var memory = UsageMemory()
    @ObservationIgnored private var reading: Task<Void, Never>?

    private init() {}

    /// Nil until the first answer of this session.
    var standing: UsageStanding? { mine.standing }
    var readAt: Date? { mine.readAt }
    /// The last read got no answer. What was there stays.
    var hasFailed: Bool { mine.hasFailed }

    /// Never what was read for somebody else.
    private var mine: UsageMemory {
        memory.person == AccountSession.shared.user?.id ? memory : UsageMemory()
    }

    func refresh(_ moment: UsageMoment) async {
        guard let person = AccountSession.shared.user?.id else { return }
        if memory.person != person {
            forget()
            memory = UsageMemory(person: person)
        }
        if let reading { return await reading.value }
        guard memory.isDue(moment, now: Date()) else { return }
        guard !NetworkStatus.shared.isOffline else { return memory.take(nil, for: person, at: Date()) }
        // Its own task: leaving the page, or letting go of the pull, does not throw the answer away.
        let task = Task { await read(for: person) }
        reading = task
        await task.value
    }

    private func read(for person: String) async {
        isReading = true
        var answer: UsageStanding?
        var hasEnded = false
        do {
            answer = try await AccountSession.shared.api.usage()
        } catch is AccountKeeper.Ending {
            hasEnded = true
        } catch {
            // The last value stays, and the page says there is no new one.
        }
        // Signed out meanwhile: `forget` has tidied up, and another read may be on its way.
        guard !Task.isCancelled else { return }
        reading = nil
        isReading = false
        // Somebody else by now: this answer is not theirs.
        guard AccountSession.shared.user?.id == person else { return }
        // If the session really is over, `forget` runs in here and the line after it finds nobody to tell.
        if hasEnded { await AccountSession.shared.sessionMayHaveEnded() }
        memory.take(answer, for: person, at: Date())
    }

    func forget() {
        reading?.cancel()
        reading = nil
        isReading = false
        memory = UsageMemory()
    }
}
