import Foundation
import Observation

/// What the Profile page knows and does. The fields start from what the app has, follow a fresh read as long as they are
/// untouched, and are sent once the person saves.
@MainActor
@Observable
final class ProfileModel {
    var fields: ProfileFields
    private(set) var isSaving = false
    private(set) var problem: ProfileProblem?
    /// Counts the problems, so the same one twice is told twice.
    private(set) var problems = 0
    private(set) var saves = 0

    /// What the problem is about.
    private var refused: ProfileFields?
    /// What the account has, as far as the app knows.
    private var saved: ProfileFields
    private var hasSaved = false
    @ObservationIgnored private var attempts = 0
    @ObservationIgnored private var reading: Task<Void, Never>?
    @ObservationIgnored private let session = AccountSession.shared

    static let savedWords = "Your profile is saved."

    init() {
        let session = AccountSession.shared
        let known = session.user.map { ProfileFields($0, username: session.username) }
            ?? ProfileFields(name: "", username: "")
        fields = known
        saved = known
    }

    var hasChanges: Bool { fields.isChanged(from: saved) }
    /// Until something is typed again.
    var showsSaved: Bool { hasSaved && !hasChanges }

    /// Only while the field still holds what was refused: under anything else the words would be wrong.
    func problem(on field: ProfileFields.Field) -> String? {
        guard let problem, problem.field == field, let refused, fields.holds(field, asIn: refused) else { return nil }
        return problem.message
    }

    // MARK: Reading

    func refresh() async {
        if let reading { return await reading.value }
        // Its own task: letting go of the pull does not throw the answer away.
        let task = Task { await read() }
        reading = task
        await task.value
        reading = nil
    }

    private func read() async {
        guard !isSaving, !NetworkStatus.shared.isOffline else { return }
        let before = attempts
        // An answer from before a save would bring the old name back.
        guard let person = await session.readPerson(), before == attempts else { return }
        // The session learns the new @name only below.
        let fresh = ProfileFields(person, username: person.username ?? session.username)
        if fields.name == saved.name { fields.name = fresh.name }
        if fields.username == saved.username { fields.username = fresh.username }
        saved = fresh
        await session.take(person)
        await session.readPublicProfile()
    }

    // MARK: Saving

    func save() {
        guard !isSaving, hasChanges, !NetworkStatus.shared.isOffline else { return }
        problem = nil
        hasSaved = false
        let sent = fields
        if let wrong = sent.problem(over: saved) { return show(wrong, about: sent) }
        isSaving = true
        attempts += 1
        // Its own task: closing the page does not cut a save off between its two halves.
        Task {
            let save = await session.saveProfile(sent, over: saved)
            isSaving = false
            guard let save else { return }
            saved = save.fields
            if let problem = save.problem { return show(problem, about: sent) }
            // What was typed meanwhile stays.
            if fields == sent { fields = saved }
            hasSaved = true
            saves += 1
        }
    }

    private func show(_ problem: ProfileProblem, about refused: ProfileFields) {
        self.problem = problem
        self.refused = refused
        problems += 1
    }
}
