import Foundation
import Observation
import WebKit

/// Who is signed in to the app. The session itself is kept and renewed by `AccountKeeper`; this is what the screens
/// read, and the one place that signs someone in or out.
@MainActor
@Observable
final class AccountSession {
    static let shared = AccountSession()

    enum Phase: Equatable {
        case signedOut
        /// A password was right and the two-step code is still due. Every screen is drawn signed out until then.
        case owesCode
        case signedIn
    }

    private(set) var phase: Phase
    private(set) var user: AccountUser?
    /// The @name, from the public profile once it has been read.
    private(set) var username: String?
    /// The account's days before deletion, while the person still has to answer the welcome-back screen.
    private(set) var deletion: AccountDeletion?
    /// Whether Delete my account is offered.
    private(set) var canDeleteAccount = false
    /// Why the person is signed out, when the server ended the session and not they.
    private(set) var signedOutNotice: String?

    @ObservationIgnored let api: SignedInAPI
    @ObservationIgnored let providers: ProviderSignInAPI
    @ObservationIgnored private let service: AccountServiceClient
    @ObservationIgnored private let keeper: AccountKeeper

    /// The stack of the window used last: where a sign-in the Studio asks for, and the welcome-back screen, appear.
    @ObservationIgnored private weak var window: PresentationStack?
    @ObservationIgnored private var started = false
    @ObservationIgnored private var offeredCode = false
    @ObservationIgnored private var isReadingDeletion = false
    @ObservationIgnored private var isAskingAboutDeletion = false
    @ObservationIgnored private var signInSheets = 0
    @ObservationIgnored private var studioWaits: [CheckedContinuation<Bool, Never>] = []

    /// Set at every sign-in and cleared by a status that needs no answer, so a read that failed is still owed after the
    /// app was closed (EXPERIENCE § 3.11).
    private static let owesDeletionRead = "account.owesDeletionRead"

    private init() {
        var store: any AccountTokenStore = AccountKeychain()
        #if DEBUG && targetEnvironment(simulator)
        if let memory = AccountUITestSeam.store { store = memory }
        #endif
        let service = AccountServiceClient(transport: AppTransport.shared)
        let keeper = AccountKeeper(client: service, store: store)
        self.service = service
        self.keeper = keeper
        api = SignedInAPI(keeper: keeper, transport: AppTransport.shared, service: service)
        providers = ProviderSignInAPI(transport: AppTransport.shared)
        // Read before the first frame, so a signed-in person never sees the signed-out screens on the way in.
        let kept = store.load()
        let standing = Self.standing(of: kept)
        let person = standing == .signedIn ? kept?.user : nil
        phase = standing
        user = person
        username = person?.username
    }

    private static func standing(of tokens: AccountTokens?) -> Phase {
        guard let tokens else { return .signedOut }
        return tokens.owesCode ? .owesCode : .signedIn
    }

    /// Connects the Studio to the account. Called at launch; calling it again changes nothing.
    func start() {
        guard !started else { return }
        started = true
        StudioAccountSeam.handoff = AccountStudioHandoff(api: api)
        StudioAccountSeam.signIn = { await AccountSession.shared.signInForStudio() }
    }

    /// A window came to the front with this stack.
    func windowIsActive(_ stack: PresentationStack) {
        window = stack
        start()
        switch phase {
        case .signedOut:
            break
        case .owesCode:
            // The app was closed before the code was given: that step comes back once, over the signed-out tabs.
            guard !offeredCode else { return }
            offeredCode = true
            stack.present(SignInLayer(reason: .finish))
        case .signedIn:
            Task { await answerOwedDeletion() }
        }
    }

    // MARK: Signing in

    func signIn(email: String, password: Redacted<String>, check: Redacted<String>) async throws {
        await adopt(try await service.signIn(email: email, password: password, captchaToken: check))
    }

    /// Google and Apple end with a one-time hash that becomes a session here.
    func signIn(tokenHash: Redacted<String>) async throws {
        await adopt(try await service.verify(tokenHash: tokenHash))
    }

    func verify(code: String) async throws {
        guard let tokens = await keeper.kept, let factor = tokens.user.factors.first else {
            throw SignInProblem.tookTooLong
        }
        let current = try await halfway()
        let challenge = try await service.challenge(factor, access: current.access)
        await adopt(try await service.verify(code: code, factor: factor, challenge: challenge, access: current.access))
    }

    /// A recovery code turns two-step sign-in off, so the renewed session owes nothing.
    func useRecoveryCode(_ code: String) async throws {
        let current = try await halfway()
        try await service.redeemRecoveryCode(code, access: current.access)
        await adopt(try await service.refresh(current.refresh))
    }

    /// The session that still owes its code; one that has ended means starting again.
    private func halfway() async throws -> AccountTokens {
        do {
            return try await keeper.current()
        } catch is AccountKeeper.Ending {
            throw SignInProblem.tookTooLong
        }
    }

    private func adopt(_ tokens: AccountTokens) async {
        let isSomebodyElse = user?.id != tokens.user.id
        await keeper.adopt(tokens)
        phase = Self.standing(of: tokens)
        guard phase == .signedIn else { return }
        user = tokens.user
        username = tokens.user.username
        signedOutNotice = nil
        UserDefaults.standard.set(true, forKey: Self.owesDeletionRead)
        // The Studio may still be signed in on its own from before, perhaps as somebody else. Emptied, it asks the app
        // who is here. When the Studio itself is waiting it is signed out already, and its page keeps its place.
        if isSomebodyElse && studioWaits.isEmpty { await StudioWebsiteData.clear() }
        Task { await readUsername() }
    }

    /// "Use a different sign-in", or the sheet closed at the code step.
    func abandonHalfSignIn() async {
        guard phase == .owesCode else { return }
        phase = .signedOut
        endOnServer(await keeper.forget())
    }

    // MARK: The Studio

    /// The Studio is signed out and asked the app to sign in (bridge `auth.required`).
    private func signInForStudio() async -> Bool {
        if phase == .signedIn { return true }
        guard let window, window.present(SignInLayer(reason: .studio)) else { return false }
        return await withCheckedContinuation { studioWaits.append($0) }
    }

    func signInSheetOpened() {
        signInSheets += 1
    }

    func signInSheetClosed() {
        signInSheets = max(0, signInSheets - 1)
        let waits = studioWaits
        studioWaits = []
        for wait in waits { wait.resume(returning: phase == .signedIn) }
    }

    // MARK: Signing out

    /// EXPERIENCE § 3.9, in its order: the session, the Studio's website data, the account's copies on this device.
    func signOut() async {
        let last = await keeper.forget()
        endHere(notice: nil)
        await StudioWebsiteData.clear()
        endOnServer(last)
    }

    /// Call when a signed-in request says the session is over. Signs out here if the kept session is really gone.
    func sessionMayHaveEnded() async {
        guard phase == .signedIn, await keeper.kept == nil, phase == .signedIn else { return }
        endHere(notice: SignInProblem.sessionEnded.message)
        await StudioWebsiteData.clear()
    }

    private func endHere(notice: String?) {
        phase = .signedOut
        user = nil
        username = nil
        deletion = nil
        canDeleteAccount = false
        signedOutNotice = notice
        UserDefaults.standard.removeObject(forKey: Self.owesDeletionRead)
        MyComicsStore.shared.forget()
    }

    /// Best effort: the session is already gone from this device.
    private func endOnServer(_ tokens: AccountTokens?) {
        guard let tokens else { return }
        let service = self.service
        Task.detached {
            var access = tokens.access
            if !TokenRenewal.isUsable(tokens.expiresAt, now: Date()) {
                guard let renewed = try? await service.refresh(tokens.refresh) else { return }
                access = renewed.access
            }
            try? await service.signOut(access: access)
        }
    }

    // MARK: Account facts

    func readUsername() async {
        guard let person = user?.id else { return }
        do {
            let name = try await api.username()
            if user?.id == person, let name { username = name }
        } catch is AccountKeeper.Ending {
            await sessionMayHaveEnded()
        } catch {
            // The name from the sign-up stays.
        }
    }

    /// Whether the account can be deleted from the app, read when the Account sheet opens.
    func readDeletionOffer() async {
        guard let person = user?.id, let status = try? await api.deletion(), user?.id == person else { return }
        canDeleteAccount = status.isAvailable && !status.needsAnswer
    }

    /// Reads the deletion status a sign-in still owes, waiting at most `seconds`. No answer shows nothing and stays owed.
    func readOwedDeletion(within seconds: Double) async {
        guard phase == .signedIn, let person = user?.id, !isReadingDeletion,
              UserDefaults.standard.bool(forKey: Self.owesDeletionRead) else { return }
        isReadingDeletion = true
        defer { isReadingDeletion = false }
        let api = self.api
        let status = try? await withThrowingTaskGroup(of: AccountDeletion?.self) { group in
            group.addTask { try await api.deletion() }
            group.addTask {
                try await Task.sleep(for: .seconds(seconds))
                return nil
            }
            defer { group.cancelAll() }
            return try await group.next() ?? nil
        }
        guard let status, user?.id == person else { return }
        canDeleteAccount = status.isAvailable && !status.needsAnswer
        if status.needsAnswer {
            deletion = status
        } else {
            settleDeletion()
        }
    }

    /// On coming back to the app and on opening My comics: the owed read, then the welcome-back screen if there is one.
    func answerOwedDeletion() async {
        // An open sign-in sheet asks for itself, before it closes.
        guard signInSheets == 0 else { return }
        await readOwedDeletion(within: 20)
        guard deletion != nil, signInSheets == 0, let window else { return }
        askAboutDeletion(in: window, whenDone: nil)
    }

    /// Shows the welcome-back screen over whatever `stack` shows. False when there is nothing to ask.
    @discardableResult
    func askAboutDeletion(in stack: PresentationStack, whenDone: (@MainActor () -> Void)?) -> Bool {
        guard deletion != nil, !isAskingAboutDeletion else { return false }
        isAskingAboutDeletion = stack.present(WelcomeBackLayer(whenDone: whenDone))
        return isAskingAboutDeletion
    }

    func welcomeBackClosed() {
        isAskingAboutDeletion = false
    }

    /// Keep my account. Throws when the server has not confirmed it.
    func keepAccount() async throws -> AccountDeletion? {
        do {
            switch try await api.keepAccount() {
            case .kept(let status):
                settleDeletion()
                return status
            case .tooLate:
                deletion = AccountDeletion(state: .purging, purgeAfter: deletion?.purgeAfter)
                return nil
            }
        } catch is AccountKeeper.Ending {
            await sessionMayHaveEnded()
            throw SignInProblem.sessionEnded
        }
    }

    private func settleDeletion() {
        deletion = nil
        UserDefaults.standard.removeObject(forKey: Self.owesDeletionRead)
    }
}

/// Signs the embedded Studio in as the person signed in here (bridge `auth.handoff`).
struct AccountStudioHandoff: StudioHandoffProviding {
    let api: SignedInAPI

    func studioHandoff(_ request: StudioHandoffRequest) async -> StudioHandoffAnswer {
        let answer = await api.handoff(request)
        if answer == .signedOut { await AccountSession.shared.sessionMayHaveEnded() }
        return answer
    }
}

/// What the Studio's pages keep on this device: their own sign-in and everything stored for the last person.
@MainActor
enum StudioWebsiteData {
    /// Posted once it is empty. A Studio page still open shows the last person's pages and has to be made again.
    static let didClear = Notification.Name("ai.dreamstreamstudio.comicstudio.studioDataCleared")

    static func clear() async {
        let store = WKWebsiteDataStore.default()
        let types = WKWebsiteDataStore.allWebsiteDataTypes()
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
            store.fetchDataRecords(ofTypes: types) { records in
                // A record is named by its site, so this covers both DreamStream hosts and leaves any other site alone.
                let ours = records.filter {
                    $0.displayName == DreamStreamHosts.apiHost || $0.displayName.hasSuffix("." + DreamStreamHosts.apiHost)
                }
                store.removeData(ofTypes: types, for: ours) { done.resume() }
            }
        }
        NotificationCenter.default.post(name: didClear, object: nil)
    }
}
