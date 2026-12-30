import Foundation
import Observation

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
    /// False while the device, just started, has not been unlocked: the system may start the app ahead of time, and the
    /// session cannot be read then. Signed out is not known to be true until this is, so nothing may be cleared for it.
    private(set) var isRead: Bool
    private(set) var user: AccountUser?
    /// The @name, from the public profile once it has been read.
    private(set) var username: String?
    /// The account's days before deletion, while the person still has to answer the welcome-back screen.
    private(set) var deletion: AccountDeletion?
    /// What Delete my account can do now; nil until the server has been asked.
    private(set) var deletionOffer: DeletionOffer?
    /// Why the person is signed out, when the server ended the session and not they.
    private(set) var signedOutNotice: String?

    @ObservationIgnored let api: SignedInAPI
    @ObservationIgnored let providers: ProviderSignInAPI
    /// A deletion asked for here that was never answered. It lasts as long as the session at most.
    @ObservationIgnored let deletionDoubt = DeletionDoubt()
    @ObservationIgnored private let service: AccountServiceClient
    @ObservationIgnored private let keeper: AccountKeeper
    @ObservationIgnored private let store: any AccountTokenStore

    /// The stack of the window used last: where a sign-in the Studio asks for, and the welcome-back screen, appear.
    @ObservationIgnored private weak var window: PresentationStack?
    /// The stack of the window the Studio opened in last. With two windows side by side the other may be the one used
    /// last.
    @ObservationIgnored weak var studioWindow: PresentationStack?
    @ObservationIgnored private var started = false
    @ObservationIgnored private var hasReadProfile = false
    @ObservationIgnored private var isReadingFirstProfile = false
    /// Counts what was saved in the profile from here, so an answer from before it is not believed.
    @ObservationIgnored private var profileSaves = 0
    @ObservationIgnored private var offeredCode = false
    @ObservationIgnored private var isReadingDeletion = false
    @ObservationIgnored private var isAskingAboutDeletion = false
    @ObservationIgnored private var signInSheets = 0
    @ObservationIgnored private var studioWaits: [CheckedContinuation<Bool, Never>] = []

    /// Set at every sign-in and cleared by a status that needs no answer, so a read that failed is still owed after the
    /// app was closed (EXPERIENCE § 3.11).
    private static let owesDeletionRead = "account.owesDeletionRead"

    private init() {
        var store: any AccountTokenStore = InstalledTokenStore(AccountKeychain())
        #if DEBUG && targetEnvironment(simulator)
        if let memory = AccountUITestSeam.store { store = memory }
        #endif
        let service = AccountServiceClient(transport: AppTransport.shared)
        let keeper = AccountKeeper(client: service, store: store)
        self.service = service
        self.keeper = keeper
        self.store = store
        api = SignedInAPI(keeper: keeper, transport: AppTransport.shared, service: service)
        providers = ProviderSignInAPI(transport: AppTransport.shared)
        // Read before the first frame, so a signed-in person never sees the signed-out screens on the way in.
        var kept: AccountTokens?
        do {
            kept = try store.load()
            isRead = true
        } catch {
            isRead = false
        }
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

    /// Connects the Studio to the account. Called at launch. While the session could not be read it is called again:
    /// when the device is unlocked, when the app is really opened, and when a window comes to the front.
    func start() {
        if !isRead { readAgain() }
        guard isRead, !started else { return }
        started = true
        ReadingSyncStore.shared.open()
        BlockedCreatorsStore.shared.open()
        // A session can end just before the app is closed: what was kept of that account goes now.
        if phase == .signedOut {
            MyComicsStore.shared.forget()
            LibraryFilterStore.shared.startedSignedOut()
            signedOutNotice = deletionDoubt.request?.notice
            deletionDoubt.forget()
        }
        StudioAccountSeam.handoff = AccountStudioHandoff(api: api)
        StudioAccountSeam.signIn = { await AccountSession.shared.signInForStudio() }
        StudioSession.shared.openAccount = { AccountSession.shared.openOverStudio() }
        StudioSession.shared.openReader = { request in
            let account = AccountSession.shared
            guard account.phase == .signedIn, let person = account.user?.id, let stack = account.studioWindow else {
                return .cancelled
            }
            return await stack.read(request, for: person)
        }
    }

    private func readAgain() {
        do {
            let kept = try store.load()
            isRead = true
            phase = Self.standing(of: kept)
            user = phase == .signedIn ? kept?.user : nil
            username = user?.username
        } catch {
            // Still locked, so no window is in front.
        }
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
            guard !offeredCode, signInSheets == 0 else { return }
            offeredCode = true
            stack.present(SignInLayer(reason: .finish))
        case .signedIn:
            Task { await answerOwedDeletion() }
            // Read once after a launch: the photo or the @name may have been changed on the web.
            if !hasReadProfile { Task { await readFirstProfile() } }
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
        let current = try await halfway()
        await adopt(try await service.stepUp(code: code, session: current))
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
        if isSomebodyElse { OwnReaderMemory.shared.forget() }
        await keeper.adopt(tokens)
        isRead = true
        phase = Self.standing(of: tokens)
        guard phase == .signedIn else { return }
        user = tokens.user
        username = tokens.user.username
        signedOutNotice = nil
        UserDefaults.standard.set(true, forKey: Self.owesDeletionRead)
        // The Studio may still be signed in on its own from before, perhaps as somebody else. Emptied, it asks the app
        // who is here. When the Studio itself is waiting it is signed out already, and its page keeps its place.
        if isSomebodyElse && studioWaits.isEmpty { await StudioSession.shared.forgetAccount() }
        Task { await readPublicProfile() }
        Task { await LibraryFilterStore.shared.signedIn(tokens.user.id) }
        ReadingSyncStore.shared.signedIn()
        BlockedCreatorsStore.shared.signedIn()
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
        // Over the Studio while it is on screen, wherever the person touched last.
        let shown = studioWindow.flatMap { $0.workspaceLevel == nil ? nil : $0 } ?? window
        // A sign-in sheet that is up there serves, such as the one for a code still owed.
        guard let shown, shown.showsSignIn || shown.present(SignInLayer(reason: .studio)) else { return false }
        return await withCheckedContinuation { studioWaits.append($0) }
    }

    /// The Studio asked for the account (bridge `nav.account`). The answer goes out while the sheet still comes up: the
    /// page waits a few seconds at most. False leaves the Studio its own account page.
    private func openOverStudio() -> Bool {
        guard let stack = studioWindow, let studio = stack.workspaceLevel else { return false }
        if stack.shows(AccountLayer.self, above: studio) { return true }
        // Photos being made ready hold links back, with nothing over the Studio: the sheet can come up.
        guard phase == .signedIn, stack.acceptsPresentation || StudioSession.shared.isAddingPhotos else { return false }
        return stack.present(AccountLayer())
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
        leaveStudio()
        await StudioSession.shared.forgetAccount()
        endOnServer(last)
    }

    /// The account is set to be deleted: signs out here in the same order. The server has ended every session of the
    /// account by itself, so there is none to end there.
    func endAfterDeletion(notice: String) async {
        await keeper.forget()
        deletionDoubt.forget()
        endHere(notice: notice)
        leaveStudio()
        await StudioSession.shared.forgetAccount()
    }

    /// The Studio closes with the account, and so does everything over it: one that stays open signed out asks for a
    /// sign-in at once. The person is back at the tab they opened it from.
    private func leaveStudio() {
        let stack = studioWindow
        let studio = stack?.workspaceLevel
        StudioSession.shared.leaveForSignOut()
        guard let stack, let studio else { return }
        // Opened from an Account sheet, the Studio would give way to that one.
        stack.dismiss(from: stack.shows(AccountLayer.self, at: studio - 1) ? studio - 1 : studio)
    }

    /// Call when a signed-in request says the session is over. Signs out here if the kept session is really gone, or if
    /// it owes its code again: that happens when the authenticator app it was verified with was removed.
    func sessionMayHaveEnded() async {
        guard phase == .signedIn else { return }
        let kept = await keeper.kept
        guard phase == .signedIn, kept?.owesCode ?? true else { return }
        endHere(notice: SignInProblem.sessionEnded.message)
        // Signing in then starts at the code, when the person asks: the sheet comes up by itself only after a launch.
        if kept != nil {
            offeredCode = true
            phase = .owesCode
        }
        await StudioSession.shared.forgetAccount()
    }

    private func endHere(notice: String?) {
        // That the account may be set to be deleted, and until when it can be kept, matters more than what ended.
        let doubtful = deletionDoubt.request(of: user?.id)?.notice
        deletionDoubt.forget()
        phase = .signedOut
        user = nil
        username = nil
        hasReadProfile = false
        deletion = nil
        deletionOffer = nil
        signedOutNotice = doubtful ?? notice
        UserDefaults.standard.removeObject(forKey: Self.owesDeletionRead)
        MyComicsStore.shared.forget()
        UsageStore.shared.forget()
        ReadingSyncStore.shared.forget()
        BlockedCreatorsStore.shared.forget()
        OwnReaderMemory.shared.forget()
        LibraryFilterStore.shared.signedOut()
        NewComicDrafts.shared.forget()
        AvatarPhotos.shared.forget()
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

    /// One read for all that ask as a window comes to the front: its shell, its account button, another window.
    private func readFirstProfile() async {
        guard !isReadingFirstProfile else { return }
        isReadingFirstProfile = true
        defer { isReadingFirstProfile = false }
        await readPublicProfile()
    }

    /// The @name and the photo, which the account service itself does not know.
    func readPublicProfile() async {
        guard phase == .signedIn, let person = user?.id else { return }
        let before = profileSaves
        do {
            let profile = try await api.publicProfile()
            guard let user, user.id == person else { return }
            hasReadProfile = true
            guard let profile, before == profileSaves else { return }
            await keep(user.with(username: profile.username).with(avatarURL: profile.avatarURL))
        } catch is AccountKeeper.Ending {
            await sessionMayHaveEnded()
        } catch {
            // What the app knew stays.
        }
    }

    /// The person signed in as they are now, after a save or a fresh read. Their photo stays: the account service, which
    /// a read asks, has none.
    func take(_ person: AccountUser) async {
        await keep(person.with(avatarURL: user?.avatarURL))
    }

    func take(photo: URL?) async {
        guard let user else { return }
        await keep(user.with(avatarURL: photo))
    }

    /// For every screen, and in the kept session, so it is there at the next launch and offline.
    private func keep(_ person: AccountUser) async {
        guard phase == .signedIn, user?.id == person.id else { return }
        if user != person { user = person }
        if let name = person.username, name != username { username = name }
        await keeper.take(person)
    }

    func profileWasSaved() {
        profileSaves += 1
    }

    /// Whether the account can be deleted from the app, read when the Account sheet opens and when the connection returns.
    func readDeletionOffer() async {
        guard let person = user?.id else { return }
        let asked = deletionDoubt.request(of: person)
        let answer = try? await api.deletion()
        guard user?.id == person else { return }
        guard let status = answer else {
            // What an earlier answer said stays. A sheet that was closed too soon has heard nothing.
            if deletionOffer == nil, !Task.isCancelled { deletionOffer = .unknown }
            return
        }
        // What a deletion asked for here came to, once its sheet is closed.
        if status.needsAnswer, deletionDoubt.request(of: person) != nil {
            return await endAfterDeletion(notice: status.signedOutNotice)
        }
        deletionDoubt.settle(asked)
        deletionOffer = DeletionOffer(status)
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
        // No answer can also mean that the session is over.
        guard let status else { return await sessionMayHaveEnded() }
        guard user?.id == person else { return }
        deletionOffer = DeletionOffer(status)
        if status.needsAnswer {
            deletion = status
            deletionDoubt.forget()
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
