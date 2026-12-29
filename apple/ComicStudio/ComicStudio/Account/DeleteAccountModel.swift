import Foundation
import Observation
import UIKit

/// What the Delete my account sheet knows and does: whose words it shows, what was typed, and one request at a time. A
/// request and the look for a lost answer go on when the sheet is gone: they decide if anybody is still signed in here.
@MainActor
@Observable
final class DeleteAccountModel {
    /// Goes when the sheet closes or the app is left; it is never kept.
    var typed = ""
    private(set) var isWorking = false
    /// Reading what became of an earlier request. Nobody pressed anything, so the sheet can still be closed.
    private(set) var isLooking = false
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
    @ObservationIgnored private var reading: Task<Void, Never>?
    @ObservationIgnored private var looking: Task<Void, Never>?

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
        look()
        readWhatIsMissing()
        try? await Task.sleep(for: .seconds(QuietRetry.progressGrace))
        isReady = true
    }

    /// Takes the place of a read under way, which may be waiting out a pause from before the connection came back.
    private func readWhatIsMissing() {
        guard isYoung == nil || details == nil else { return }
        reading?.cancel()
        reading = Task {
            await readBoth()
            if !Task.isCancelled { isReady = true }
        }
    }

    private func readBoth() async {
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
            let answer = try await session.api.deletionDetails()
            guard session.user?.id == person else { return }
            details = answer.details
            // It was asked for already, so there is nothing to confirm. A request that is out brings its own answer.
            if answer.status.needsAnswer, !isWorking { await finish(.scheduled(answer.status)) }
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
        guard let person, !isWorking, !isLooking, isConfirmed else { return }
        let typed = self.typed
        isWorking = true
        problem = nil
        Task {
            await finish(await session.api.deleteAccount(person, typed: typed, doubt: session.deletionDoubt))
            isWorking = false
        }
    }

    /// Back in the app, or connected again: looks for an answer that was lost, and reads what is still missing.
    func cameBack() {
        guard !isWorking else { return }
        look()
        readWhatIsMissing()
    }

    /// Finds out what became of an earlier request, from this sheet or one before it, that was never answered.
    private func look() {
        guard let person, session.deletionDoubt.request(of: person) != nil else { return }
        looking?.cancel()
        isLooking = true
        // True until the answer is here.
        problem = .unknown
        looking = Task {
            let outcome = await session.api.deletionOutcome(of: person, doubt: session.deletionDoubt)
            guard !Task.isCancelled else { return }
            await finish(outcome)
            isLooking = false
        }
    }

    func closed() {
        typed = ""
        reading?.cancel()
        // Said only now: VoiceOver would drop it while the screen changes.
        guard session.user == nil, let notice = session.signedOutNotice else { return }
        UIAccessibility.post(notification: .announcement, argument: notice)
    }

    private func finish(_ outcome: DeletionOutcome) async {
        guard session.user?.id == person else { return }
        switch outcome {
        case .scheduled(let status):
            // The sheet closes by itself once nobody is signed in, and the signed-out screens show the line.
            await session.endAfterDeletion(notice: status.signedOutNotice)
        case .signedOut:
            await session.sessionMayHaveEnded()
        case .problem(let problem):
            // A look that found out nothing new is not told again.
            guard problem != self.problem else { return }
            self.problem = problem
            failures += 1
        }
    }
}
