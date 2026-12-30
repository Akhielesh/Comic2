import AuthenticationServices
import CryptoKit
import Foundation
import Observation
import Security

/// Why the sign-in sheet is up, in its first line (EXPERIENCE § 3.1).
enum SignInReason {
    case account, myComics, studio, studioComic, readingSync, block
    /// A sign-in from before the app was closed still owes its code.
    case finish

    var line: String {
        switch self {
        case .account: return "Sign in or create an account."
        case .myComics: return "Sign in to see your comics."
        case .studio: return "Sign in to make comics. Reading stays free."
        case .studioComic: return "Sign in to open this comic."
        case .readingSync: return "Sign in to keep your place on every device."
        case .block: return "Sign in to block a creator."
        case .finish: return "Finish signing in."
        }
    }
}

/// What the sign-in sheet knows and does: which step it is on, what was typed, and one attempt at a time.
@MainActor
@Observable
final class SignInModel {
    enum Step: Equatable {
        /// Apple, Google or email. Only a build that can offer one of the first two starts here.
        case choose
        case email, code, profile
    }

    /// The control that shows progress. The others stay as they are.
    enum Work: Equatable {
        case email, apple, google, code, profile
    }

    enum Field: Hashable {
        case email, password, code, recoveryCode, firstName, lastName, username
    }

    private(set) var step: Step
    private(set) var options = SignInOptions.emailOnly
    /// The server has not said yet whether Google or Apple is ready. It may have to wake up first.
    private(set) var isAskingForWays = SignInOptions.mayHaveProvider(.current)
    private(set) var work: Work?
    /// What went wrong, said once beside what it is about.
    private(set) var problem: String?
    /// The field that fixes it. The counter makes the same field worth focusing again.
    private(set) var fieldToFix: Field?
    private(set) var problems = 0
    /// A calm line that is not a problem, such as after the web sign-up closes.
    private(set) var note: String?
    /// Set once somebody is signed in: the sheet closes.
    private(set) var isDone = false

    var email = ""
    var password = ""
    var showsPassword = false
    var code = ""
    var recoveryCode = ""
    var usesRecoveryCode = false
    var profile = SignupProfile()
    private(set) var newPerson: ProviderSignInAPI.NewPerson?

    let check = PersonCheck()
    @ObservationIgnored private let session = AccountSession.shared
    @ObservationIgnored private var task: Task<Void, Never>?
    @ObservationIgnored private var isOpen = false
    /// The app was in the background during this attempt.
    @ObservationIgnored private var leftDuringWork = false
    @ObservationIgnored private var appleNonce: Redacted<String>?
    @ObservationIgnored private var codeTries = CodeTries()
    /// A password from this form was refused, and none has been right since.
    @ObservationIgnored private var passwordWasRefused = false

    init() {
        if AccountSession.shared.phase == .owesCode {
            step = .code
        } else {
            step = SignInOptions.mayHaveProvider(.current) ? .choose : .email
        }
    }

    var canGoBack: Bool { step == .email && mayChoose }
    /// There is, or may still be, more than email to choose from.
    private var mayChoose: Bool { options.hasProvider || isAskingForWays }

    // MARK: Steps

    func opened() async {
        if step == .email { check.prepare() }
        await askForWays()
    }

    /// The connection is back: a server that could not be asked before is asked again.
    func connectionReturned() async {
        if check.state == .failed { check.renew() }
        guard !mayChoose, SignInOptions.mayHaveProvider(.current) else { return }
        isAskingForWays = true
        await askForWays()
    }

    /// Asked on every step: the code step can lead back to the ways in.
    private func askForWays() async {
        guard isAskingForWays else { return }
        let options = await session.providers.options(capabilities: .current)
        guard !Task.isCancelled else { return }
        self.options = options
        isAskingForWays = false
        // With email as the only way in there is nothing to choose.
        if !options.hasProvider && step == .choose { chooseEmail() }
    }

    /// Google, if it was still connecting, does not come up over the form any more.
    func chooseEmail() {
        cancelWork()
        clearProblem()
        step = .email
        check.stop()
        check.prepare()
    }

    func goBack() {
        cancelWork()
        forgetRefusedPassword()
        clearProblem()
        note = nil
        step = .choose
        check.stop()
    }

    func appeared() {
        guard !isOpen else { return }
        isOpen = true
        session.signInSheetOpened()
    }

    func wentAway() {
        check.wentAway()
        if work != nil { leftDuringWork = true }
    }

    func cameBack() {
        check.cameBack()
    }

    /// The sheet left the screen: nothing more is sent, and whoever asked for the sign-in hears how it ended.
    func closed() {
        cancelWork()
        forgetRefusedPassword()
        check.stop()
        guard isOpen else { return }
        isOpen = false
        session.signInSheetClosed()
    }

    /// Leaves the code step for good: the half-finished sign-in is signed out.
    func giveUpCode() async {
        cancelWork()
        await session.abandonHalfSignIn()
    }

    func useDifferentSignIn() {
        cancelWork()
        clearProblem()
        code = ""
        codeTries = CodeTries()
        recoveryCode = ""
        usesRecoveryCode = false
        emptyPassword()
        newPerson = nil
        step = mayChoose ? .choose : .email
        if step == .email { check.renew() }
        Task { await session.abandonHalfSignIn() }
    }

    func toggleRecovery() {
        clearProblem()
        usesRecoveryCode.toggle()
    }

    /// The web's sign-up or reset page was closed.
    func returnedFromWeb(afterSignUp: Bool) {
        // The answer to a try may have come while the page was up.
        forgetRefusedPassword()
        clearProblem()
        note = afterSignUp ? "Confirm your email, then sign in here." : "Once your password is changed, sign in here."
    }

    // MARK: Email

    /// The person leaves the form, for good or for a web page. After a refused password nothing stays in the field, so
    /// the system has no wrong one to offer to save. One that is being tried may be the right one, and stays.
    func forgetRefusedPassword() {
        if passwordWasRefused && work != .email { emptyPassword() }
    }

    private func emptyPassword() {
        password = ""
        passwordWasRefused = false
    }

    func signIn() {
        guard SignInForm.looksLikeEmail(email) else {
            return show("Enter your full email address.", fix: .email)
        }
        guard !password.isEmpty else { return show("Enter your password.", fix: .password) }
        let email = self.email, password = Redacted(self.password)
        run(.email) { [self] in
            // The token is spent whatever the answer: another try starts with a new page.
            // A check that could not run says so beside its own Try again.
            defer {
                if step == .email && !isDone && !Task.isCancelled && check.state != .failed { check.renew() }
            }
            let token = try await check.takeToken()
            try await session.signIn(email: email, password: password, check: token)
            await afterSession()
        }
    }

    // MARK: Two-step code

    /// The field changed. Only digits stay in it, and a whole new code goes without the button: a number pad has no
    /// Return, and a code the system filled in needs no second look.
    func codeChanged() {
        let digits = SignInForm.codeDigits(code)
        guard digits == code else { return code = digits }
        if work == nil && codeTries.sendsByItself(code) { verifyCode() }
    }

    func verifyCode() {
        // Return on a hardware keyboard, right after the sixth digit sent it.
        guard work == nil else { return }
        guard SignInForm.isWholeCode(code) else { return show("Enter all 6 digits.", fix: .code) }
        guard !codeTries.isRefused(code) else { return show(SignInProblem.wrongCode.message, fix: .code) }
        let code = self.code
        codeTries.sending(code)
        run(.code) { [self] in
            try await session.verify(code: code)
            await afterSession()
        }
    }

    func useRecoveryCode() {
        guard SignInForm.looksLikeRecoveryCode(recoveryCode) else {
            return show(SignInProblem.wrongRecoveryCode.message, fix: .recoveryCode)
        }
        let code = recoveryCode
        run(.code) { [self] in
            try await session.useRecoveryCode(code)
            await afterSession()
        }
    }

    // MARK: Google and Apple

    /// `open` shows Google's page in the system's browser sheet and answers with the address it came back to.
    func continueWithGoogle(open: @escaping @MainActor (URL) async throws -> URL) {
        run(.google) { [self] in
            // Given up for email, the check belongs to the form by now.
            defer { if !Task.isCancelled { check.stop() } }
            let secret = try Self.secret()
            let token = try await check.takeToken()
            let start = try await session.providers.startGoogle(
                challenge: Base64URL.encode(Data(SHA256.hash(data: Data(secret.value.utf8)))), captchaToken: token
            )
            guard case .grant(let grant) = GoogleCallback(try await open(start)) else {
                throw SignInProblem.told(GoogleCallback.failedMessage)
            }
            try await finish(try await session.providers.finishGoogle(grant: grant, secret: secret))
        }
    }

    /// Apple signs this value back to us, which ties its answer to this attempt.
    func prepareApple(_ request: ASAuthorizationAppleIDRequest) {
        request.requestedScopes = [.fullName, .email]
        guard let nonce = try? Self.secret() else { return }
        appleNonce = nonce
        request.nonce = SHA256.hash(data: Data(nonce.value.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    func finishApple(_ result: Result<ASAuthorization, Error>) {
        switch result {
        case .failure(let error):
            // Closing Apple's sheet is not a problem to report.
            if (error as? ASAuthorizationError)?.code != .canceled { show(SignInProblem.dropped.message) }
        case .success(let authorization):
            guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
                  let identity = credential.identityToken.flatMap({ String(data: $0, encoding: .utf8) }),
                  let code = credential.authorizationCode.flatMap({ String(data: $0, encoding: .utf8) }),
                  let nonce = appleNonce else { return show(SignInProblem.dropped.message) }
            appleNonce = nil
            let name = credential.fullName
            run(.apple) { [self] in
                try await finish(try await session.providers.finishApple(
                    identityToken: Redacted(identity), authorizationCode: Redacted(code), nonce: nonce,
                    givenName: name?.givenName, familyName: name?.familyName
                ))
            }
        }
    }

    private func finish(_ answer: ProviderSignInAPI.Answer) async throws {
        switch answer {
        case .signedIn(let hash):
            try await session.signIn(tokenHash: hash)
            await afterSession()
        case .needsProfile(let person):
            // Starting again after a wait keeps what was filled in.
            if AccountUser.filled(profile.firstName) == nil { profile.firstName = person.firstName }
            if AccountUser.filled(profile.lastName) == nil { profile.lastName = person.lastName }
            newPerson = person
            step = .profile
        }
    }

    // MARK: Finish your signup

    func finishProfile() {
        guard let person = newPerson else { return }
        if AccountUser.filled(profile.firstName) == nil { return show("Add your first name.", fix: .firstName) }
        if !profile.isUsernameValid { return show(SignupProfile.usernameRule, fix: .username) }
        if profile.birthday == nil { return show("Add your date of birth.") }
        if !profile.acceptsTerms { return show("Agree to the Terms to finish.") }
        let profile = self.profile
        run(.profile) { [self] in
            do {
                try await finish(try await session.providers.finish(person, profile: profile))
            } catch let refusal as ProviderSignInAPI.ProfileRefusal {
                newPerson?.grant = refusal.grant
                show(refusal.message, fix: refusal.isUsername ? .username : nil)
            } catch SignInProblem.tookTooLong {
                newPerson = nil
                step = mayChoose ? .choose : .email
                throw SignInProblem.tookTooLong
            }
        }
    }

    // MARK: One attempt at a time

    private func afterSession() async {
        emptyPassword()
        code = ""
        guard session.phase == .signedIn else {
            check.stop()
            step = .code
            return
        }
        // The welcome-back question comes before anything else, so its answer is waited for, but not for long.
        await session.readOwedDeletion(within: 5)
        check.stop()
        isDone = true
    }

    private func run(_ work: Work, _ attempt: @escaping @MainActor () async throws -> Void) {
        guard self.work == nil else { return }
        clearProblem()
        note = nil
        self.work = work
        leftDuringWork = false
        task = Task { [weak self] in
            var failure: Error?
            do {
                try await attempt()
            } catch {
                failure = error
            }
            guard let self, !Task.isCancelled else { return }
            self.work = nil
            if let failure { self.report(failure) }
        }
    }

    private func cancelWork() {
        task?.cancel()
        task = nil
        work = nil
    }

    private func report(_ error: Error) {
        if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin { return }
        if step == .email && leftDuringWork && SignInProblem.isInterruption(error) {
            note = SignInProblem.interrupted
            return
        }
        guard let problem = SignInProblem.from(error) else { return }
        switch problem {
        case .checkFailed where check.state == .failed:
            // The check says so itself, beside its own Try again.
            problems += 1
        case .wrongPassword:
            passwordWasRefused = true
            show(problem.message, fix: .password)
        case .wrongCode, .codeExpired:
            codeTries.wasRefused()
            // A code put right while the answer was on its way stays, and goes now.
            if codeTries.isRefused(code) { code = "" }
            if codeTries.sendsByItself(code) { return verifyCode() }
            show(problem.message, fix: .code)
        case .wrongRecoveryCode:
            show(problem.message, fix: .recoveryCode)
        case .emailHasAccount:
            if let email = newPerson?.email, !email.isEmpty { self.email = email }
            newPerson = nil
            chooseEmail()
            show(problem.message, fix: self.email.isEmpty ? .email : .password)
        case .tookTooLong, .sessionEnded:
            if step == .code { useDifferentSignIn() }
            show(SignInProblem.tookTooLong.message)
        default:
            show(problem.message)
        }
    }

    private func show(_ message: String, fix field: Field? = nil) {
        note = nil
        problem = message
        fieldToFix = field
        problems += 1
    }

    /// What to say under `field`, or, for nil, what no field on the step fixes.
    func problem(on field: Field?) -> String? {
        fieldToFix == field ? problem : nil
    }

    func clearProblem() {
        problem = nil
        fieldToFix = nil
    }

    /// 32 random bytes that only this attempt knows.
    private static func secret() throws -> Redacted<String> {
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else {
            throw SignInProblem.unavailable
        }
        return Redacted(Base64URL.encode(Data(bytes)))
    }
}
