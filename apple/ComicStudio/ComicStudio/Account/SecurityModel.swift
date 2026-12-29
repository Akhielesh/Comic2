import Foundation
import Observation

/// What the Security page knows and does: a new password, the other devices, and what the account says about both.
@MainActor
@Observable
final class SecurityModel {
    var password = "" {
        didSet { if password != oldValue { mayHaveChanged = false } }
    }
    var confirmation = "" {
        didSet { if confirmation != oldValue { mayHaveChanged = false } }
    }
    private(set) var isChanging = false
    private(set) var problem: String?
    /// The field that fixes it.
    private var fieldToFix: PasswordRules.Field?
    private(set) var hasChanged = false

    private(set) var isSigningOut = false
    private(set) var signOutProblem: String?
    private(set) var hasSignedOutOthers = false

    /// Nil until the list has been read.
    private(set) var devices: [AccountDevice]?
    private(set) var hasFailed = false
    /// When the list was read, for "5 minutes ago".
    private(set) var readAt = Date()

    /// What there is to tell the person now. The counters make the same words twice worth telling twice.
    private(set) var news = ""
    /// The field the latest problem sends the person to: none when it is about the other devices.
    private(set) var fieldToOpen: PasswordRules.Field?
    private(set) var problems = 0
    private(set) var successes = 0

    /// An answer about these very words never came, and none since has settled it.
    @ObservationIgnored private var mayHaveChanged = false
    @ObservationIgnored private var reading: Task<Void, Never>?
    @ObservationIgnored private let session = AccountSession.shared

    static let changedWords = "Your password is changed."
    static let othersWords = "All other devices have been signed out."

    /// Both fields hold something.
    var isFilledIn: Bool { !password.isEmpty && !confirmation.isEmpty }

    func problem(on field: PasswordRules.Field?) -> String? {
        fieldToFix == field ? problem : nil
    }

    // MARK: The password

    /// The page has gone, or the app is in the background: nothing of a password stays on it.
    func clearPassword() {
        password = ""
        confirmation = ""
    }

    func changePassword() {
        guard !isChanging, !NetworkStatus.shared.isOffline, let person = session.user?.id else { return }
        problem = nil
        fieldToFix = nil
        hasChanged = false
        if let wrong = PasswordRules.problem(password: password, confirmation: confirmation) {
            return show(wrong.message, fix: wrong.field)
        }
        let secret = Redacted(password)
        let isAgain = mayHaveChanged
        isChanging = true
        // Its own task: closing the page does not cut a change off halfway.
        Task {
            var refusal: PasswordProblem?
            do {
                try await session.api.changePassword(secret, for: person)
            } catch is AccountKeeper.Ending {
                isChanging = false
                return await session.sessionMayHaveEnded()
            } catch {
                refusal = error as? PasswordProblem ?? .unavailable
            }
            isChanging = false
            guard session.user?.id == person else { return }
            guard let refusal, !refusal.isDone(afterUnsure: isAgain) else {
                clearPassword()
                hasChanged = true
                return succeeded(Self.changedWords)
            }
            mayHaveChanged = refusal.leavesDoubt(afterUnsure: isAgain)
            show(refusal.said(afterUnsure: isAgain).message, fix: refusal.isAboutTheWords ? .password : nil)
        }
    }

    private func show(_ text: String, fix field: PasswordRules.Field?) {
        problem = text
        fieldToFix = field
        failed(text, open: field)
    }

    private func failed(_ words: String, open field: PasswordRules.Field?) {
        news = words
        fieldToOpen = field
        problems += 1
    }

    private func succeeded(_ words: String) {
        news = words
        successes += 1
    }

    // MARK: Other devices

    func signOutOthers() {
        guard !isSigningOut, let person = session.user?.id else { return }
        signOutProblem = nil
        hasSignedOutOthers = false
        isSigningOut = true
        Task {
            var failure: Error?
            do {
                try await session.api.signOutOthers(for: person)
            } catch is AccountKeeper.Ending {
                isSigningOut = false
                return await session.sessionMayHaveEnded()
            } catch {
                failure = error
            }
            isSigningOut = false
            guard session.user?.id == person else { return }
            if let failure {
                let words = SignInProblem.from(failure) == .offline
                    ? "You’re offline. Your other devices are still signed in."
                    : "Couldn’t sign out your other devices. Try again in a moment."
                signOutProblem = words
                return failed(words, open: nil)
            }
            hasSignedOutOthers = true
            succeeded(Self.othersWords)
            await refresh()
        }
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
        guard !NetworkStatus.shared.isOffline, let id = session.user?.id else { return }
        async let person = session.readPerson()
        do {
            let list = try await session.api.devices()
            guard session.user?.id == id else { return }
            devices = list
            readAt = Date()
            hasFailed = false
        } catch is AccountKeeper.Ending {
            await session.sessionMayHaveEnded()
        } catch {
            hasFailed = true
        }
        if let person = await person { await session.take(person) }
    }
}
