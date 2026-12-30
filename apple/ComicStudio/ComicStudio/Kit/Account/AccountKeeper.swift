import Foundation

/// The device has not been unlocked since it started, so what is kept cannot be read yet. It does not say that nobody
/// is signed in.
public struct AccountStoreLocked: Error, Sendable, Equatable {
    public init() {}
}

/// Where the session is kept between launches. The app uses the Keychain; tests use memory.
public protocol AccountTokenStore: Sendable {
    /// Throws `AccountStoreLocked` while the store cannot be read.
    func load() throws -> AccountTokens?
    /// nil removes it.
    func save(_ tokens: AccountTokens?)
}

/// The Keychain outlives a deleted app. A session that another install left there is removed, never used: whoever
/// installs the app again starts signed out.
public struct InstalledTokenStore: AccountTokenStore, @unchecked Sendable {
    private static let mark = "account.keptByThisInstall"

    private let store: any AccountTokenStore
    /// Goes with the app when it is deleted. Safe to use from any thread.
    private let settings: UserDefaults
    private let locked = SeenLocked()

    /// Shared by the copies of the store.
    private final class SeenLocked: @unchecked Sendable {
        private let lock = NSLock()
        private var isSet = false

        var value: Bool { lock.withLock { isSet } }
        func set() { lock.withLock { isSet = true } }
    }

    public init(_ store: any AccountTokenStore, settings: UserDefaults = .standard) {
        self.store = store
        self.settings = settings
    }

    public func load() throws -> AccountTokens? {
        let kept: AccountTokens?
        do {
            kept = try store.load()
        } catch {
            locked.set()
            throw error
        }
        guard let tokens = kept else { return nil }
        // An app started while the device was locked can go on finding its settings empty after the unlock. A missing
        // mark says nothing then; the next launch looks again.
        guard settings.bool(forKey: Self.mark) || locked.value else {
            store.save(nil)
            return nil
        }
        return tokens
    }

    public func save(_ tokens: AccountTokens?) {
        if tokens != nil { settings.set(true, forKey: Self.mark) }
        store.save(tokens)
    }
}

/// Holds the session and renews it. A refresh token works once, so there is one renewal at a time: everyone who asks
/// while it runs waits for the same answer. The new session is stored before anyone uses it.
public actor AccountKeeper {
    public enum Ending: Error, Sendable, Equatable {
        /// Nobody is signed in, or the session is over. Sign in again.
        case signedOut
    }

    private let client: AccountServiceClient
    private let store: any AccountTokenStore
    private let now: @Sendable () -> Date
    private var tokens: AccountTokens?
    /// The store was locked when it was read, so who is signed in is not known yet.
    private var isUnread = false
    /// Counts sign-ins and sign-outs, so a renewal that ends after one of them is dropped.
    private var generation = 0
    private var renewal: Task<AccountTokens, Error>?

    public init(client: AccountServiceClient, store: any AccountTokenStore,
                now: @escaping @Sendable () -> Date = { Date() }) {
        self.client = client
        self.store = store
        self.now = now
        do {
            tokens = try store.load()
        } catch {
            isUnread = true
        }
    }

    /// Reads what a locked store could not give, once it can. Every way to the session starts here.
    private func readIfOwed() {
        guard isUnread else { return }
        do {
            tokens = try store.load()
            isUnread = false
        } catch {
            // Still locked: asked again next time.
        }
    }

    /// A finished sign-in (or its next step) takes the place of whatever was kept.
    public func adopt(_ tokens: AccountTokens) {
        begin(with: tokens)
    }

    /// Forgets the session on this device and answers with it, so the caller can end it on the server too.
    @discardableResult
    public func forget() -> AccountTokens? {
        readIfOwed()
        let last = tokens
        begin(with: nil)
        return last
    }

    /// The session as it is kept, without renewing it.
    public var kept: AccountTokens? {
        readIfOwed()
        return tokens
    }

    /// The person as the account has them now, in the kept session. Its tokens, and a renewal under way, stay as they
    /// are. Two-step sign-in turned on or off elsewhere is left to the next renewal, which decides about the code.
    public func take(_ user: AccountUser) {
        readIfOwed()
        guard let tokens, tokens.user.id == user.id, tokens.user != user else { return }
        let next = tokens.with(user)
        guard next.owesCode == tokens.owesCode else { return }
        self.tokens = next
        store.save(next)
    }

    /// A session whose access token is good to send. Throws `Ending.signedOut` when there is none any more; a passing
    /// failure to renew uses the current token while it still works.
    public func current() async throws -> AccountTokens {
        readIfOwed()
        guard let tokens else { throw Ending.signedOut }
        guard TokenRenewal.isDue(tokens.expiresAt, now: now()) else { return tokens }
        do {
            return try await renewed()
        } catch let ending as Ending {
            throw ending
        } catch {
            guard let tokens = self.tokens else { throw Ending.signedOut }
            guard TokenRenewal.isUsable(tokens.expiresAt, now: now()) else { throw error }
            return tokens
        }
    }

    /// Renews after a request was refused with `access`. If it has been renewed since, that session is the answer.
    public func renew(after access: Redacted<String>) async throws -> AccountTokens {
        readIfOwed()
        guard let tokens else { throw Ending.signedOut }
        guard tokens.access == access else { return tokens }
        return try await renewed()
    }

    private func begin(with tokens: AccountTokens?) {
        generation += 1
        renewal = nil
        isUnread = false
        self.tokens = tokens
        store.save(tokens)
    }

    private func renewed() async throws -> AccountTokens {
        if let renewal { return try await renewal.value }
        guard let tokens else { throw Ending.signedOut }
        let started = generation
        // Its own task: a caller that goes away does not cancel a renewal the others wait for, or lose the new token.
        let task = Task { try await self.renew(tokens, generation: started) }
        renewal = task
        return try await task.value
    }

    private func renew(_ old: AccountTokens, generation started: Int) async throws -> AccountTokens {
        defer { if generation == started { renewal = nil } }
        do {
            var next = try await client.refresh(old.refresh)
            guard generation == started else { return try newest() }
            // The service knows only the @name of the sign-up, and no photo. The kept ones were read or saved since.
            if let kept = tokens?.user, kept.id == next.user.id {
                next = next.with(next.user.with(username: kept.username).with(avatarURL: kept.avatarURL))
            }
            tokens = next
            store.save(next)
            return next
        } catch {
            guard generation == started else { return try newest() }
            guard let failure = error as? AccountServiceFailure, failure.endsSession else { throw error }
            begin(with: nil)
            throw Ending.signedOut
        }
    }

    private func newest() throws -> AccountTokens {
        guard let tokens else { throw Ending.signedOut }
        return tokens
    }
}

private extension AccountTokens {
    func with(_ user: AccountUser) -> AccountTokens {
        AccountTokens(access: access, refresh: refresh, expiresAt: expiresAt, user: user)
    }
}
