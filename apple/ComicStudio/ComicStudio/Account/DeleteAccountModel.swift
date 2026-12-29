import Foundation
import Observation
import UIKit

/// What the Delete my account sheet knows and does: whose words it shows, what was typed, and one request at a time. A
/// request goes on when the sheet is gone, because its answer decides whether anybody is still signed in here.
@MainActor
@Observable
final class DeleteAccountModel {
    /// Goes when the sheet closes or the app is left; it is never kept.
    var typed = ""
    private(set) var isWorking = false
    private(set) var problem: DeletionProblem?
    /// Goes up with every attempt that failed, so the same problem is told again.
    private(set) var failures = 0

    private var isReady = false
    /// Nil until the account has answered.
    private var isYoung: Bool?
    private var details: DeletionDetails?

    @ObservationIgnored private let session = AccountSession.shared
    /// Whose account the sheet is about. An answer that comes once nobody or somebody else is signed in is dropped.
    @ObservationIgnored private let person = AccountSession.shared.user?.id
    @ObservationIgnored private let day = AccountDeletion.day(askedAt: Date())
    @ObservationIgnored private var isReading = false
    /// Said once the sheet has closed: VoiceOver would drop it while the screen changes.
    @ObservationIgnored private var lastWords: String?

    /// Nil until it is known whose words they are, so a young creator does not see the others' first.
    var words: DeletionWords? {
        guard isReady else { return nil }
        return DeletionWords(isYoung: isYoung ?? false, day: day, details: details ?? DeletionDetails())
    }

    var isConfirmed: Bool { DeletionWords.isConfirmed(typed) }

    // MARK: The words

    /// The words wait for the answers they depend on no longer than the app's usual pause. One that comes later still
    /// changes them, and without any they are the web's for everybody.
    func opened() async {
        let patience = Task {
            try? await Task.sleep(for: .seconds(QuietRetry.progressGrace))
            if !Task.isCancelled { isReady = true }
        }
        await readWhatIsMissing()
        patience.cancel()
        isReady = true
    }

    private func readWhatIsMissing() async {
        guard !isReading else { return }
        isReading = true
        defer { isReading = false }
        async let caps: Void = readCaps()
        async let extra: Void = readDetails()
        _ = await (caps, extra)
    }

    private func readCaps() async {
        guard isYoung == nil else { return }
        do {
            let caps = try await session.api.caps()
            if session.user?.id == person { isYoung = caps.isYoungCreator }
        } catch is AccountKeeper.Ending {
            await sessionEndedWhileReading()
        } catch {
            // The same truths, in the words for everybody.
        }
    }

    private func readDetails() async {
        guard details == nil else { return }
        do {
            let details = try await session.api.deletionDetails()
            if session.user?.id == person { self.details = details }
        } catch is AccountKeeper.Ending {
            await sessionEndedWhileReading()
        } catch {
            // The lines that everybody reads stay.
        }
    }

    /// While the account is being deleted this is what is meant to happen, and that answer has the words for it.
    private func sessionEndedWhileReading() async {
        if !isWorking { await session.sessionMayHaveEnded() }
    }

    // MARK: Deleting

    func delete() {
        guard let person, !isWorking, isConfirmed else { return }
        // The answer to an earlier request may still be out: its status is read before anything is asked again.
        let typed = self.typed, looksFirst = problem == .unknown
        work { await $0.deleteAccount(person, typed: typed, looksFirst: looksFirst) }
    }

    /// Back in the app, or connected again: reads what is still missing, and looks for an answer that was lost.
    func cameBack() {
        guard let person, !isWorking else { return }
        if problem == .unknown {
            work { await $0.deletionOutcome(of: person) }
        } else if isYoung == nil || details == nil {
            Task { await readWhatIsMissing() }
        }
    }

    func closed() {
        typed = ""
        guard let lastWords else { return }
        UIAccessibility.post(notification: .announcement, argument: lastWords)
        self.lastWords = nil
    }

    private func work(_ request: @escaping @Sendable (SignedInAPI) async -> DeletionOutcome) {
        isWorking = true
        problem = nil
        Task {
            await finish(await request(session.api))
            isWorking = false
        }
    }

    private func finish(_ outcome: DeletionOutcome) async {
        guard session.user?.id == person else { return }
        switch outcome {
        case .scheduled(let status):
            await end(saying: status.signedOutNotice)
        case .uncertainlySignedOut:
            await end(saying: AccountDeletion.uncertainNotice(day: day))
        case .signedOut:
            await session.sessionMayHaveEnded()
        case .problem(let problem):
            self.problem = problem
            failures += 1
        }
    }

    /// The sheet closes by itself once nobody is signed in, and the signed-out screens show the line.
    private func end(saying notice: String) async {
        lastWords = notice
        await session.endAfterDeletion(notice: notice)
    }
}
