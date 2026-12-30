import Foundation
import Observation

/// One report being written: what was chosen and typed, the check that a person is sending it, and one attempt at a
/// time. What was typed stays until the sheet closes; it is never kept to be sent later.
@MainActor
@Observable
final class ReportModel {
    enum Step: Equatable {
        case writing, sending, sent
    }

    let subject: ReportSubject
    private(set) var step = Step.writing
    private(set) var reason: ReportReason?
    var isAboutPage = true
    var note = ""
    private(set) var problem: ReportProblem?
    /// Goes up with every attempt that failed, so the same problem is told again.
    private(set) var failures = 0

    let check = PersonCheck()
    @ObservationIgnored private var task: Task<Void, Never>?
    /// The report tried last and its name: the same report tried again keeps it, a changed one is a new report.
    @ObservationIgnored private var attempt: (report: ComicReport, id: UUID)?

    init(subject: ReportSubject) {
        self.subject = subject
    }

    /// There is something a swipe should not throw away.
    var holdsWork: Bool {
        step == .sending || step == .writing && !note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    /// The check starts with the first reason: opening the sheet alone loads nothing, and the check is usually done
    /// by the time the person taps Send.
    func choose(_ reason: ReportReason) {
        self.reason = reason
        if subject.needsPersonCheck { check.prepare() }
    }

    func send() {
        guard step == .writing, let reason else { return }
        let report = ComicReport(subject: subject, reason: reason, isAboutPage: isAboutPage, note: note)
        problem = nil
        step = .sending
        task = Task { await deliver(report) }
    }

    private func deliver(_ report: ComicReport) async {
        do {
            let session = AccountSession.shared
            let isSignedIn = session.phase == .signedIn
            if subject.picture != nil {
                try await session.api.reportPicture(report)
            } else {
                let token = try await subject.needsPersonCheck ? check.takeToken() : nil
                let client = ComicReportClient(transport: AppTransport.shared,
                                               keeper: isSignedIn ? session.api.keeper : nil)
                try await client.send(report, check: token, submission: name(of: report))
            }
            guard !Task.isCancelled else { return }
            step = .sent
            check.stop()
            if isSignedIn { await session.sessionMayHaveEnded() }
        } catch {
            guard !Task.isCancelled else { return }
            step = .writing
            if error is AccountKeeper.Ending { await AccountSession.shared.sessionMayHaveEnded() }
            guard let problem = ReportProblem.from(error) else { return }
            // A check that could not run says so itself, beside its own Try again. Kept here as well, the line would
            // come up once that try starts, when there is nothing left to complete.
            self.problem = problem == .checkFailed && check.state == .failed ? nil : problem
            failures += 1
            // Each token is good for one attempt. Offline, the next one waits for the next try.
            if subject.needsPersonCheck && problem != .offline && check.state != .failed { check.renew() }
        }
    }

    private func name(of report: ComicReport) -> UUID {
        if let attempt, attempt.report == report { return attempt.id }
        let id = UUID()
        attempt = (report, id)
        return id
    }

    func cameBackOnline() {
        if problem == .offline { problem = nil }
        if check.state == .failed { check.renew() }
    }

    /// The sheet left the screen: nothing more is sent.
    func closed() {
        task?.cancel()
        task = nil
        check.stop()
        if step == .sending { step = .writing }
    }
}
