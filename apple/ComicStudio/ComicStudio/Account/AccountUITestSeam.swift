#if DEBUG && targetEnvironment(simulator)
import Foundation

/// D6: the account in UI tests, in Debug simulator builds only. A launch with any `COMIC_UI_TEST_` key keeps its session
/// in memory, so a test never reads or leaves one in the simulator's Keychain.
/// - `COMIC_UI_TEST_ACCOUNT`: `signedIn` starts as an invented person; `owesCode` starts with their two-step code due.
/// - `COMIC_UI_TEST_PERSON_CHECK`: `passes` answers the person check with a made-up token instead of loading its page;
///   `fails` answers that it could not run.
/// - `COMIC_UI_TEST_PHOTO`: a picture in base64, for the file of every profile photo and for what the photo picker, which
///   a test cannot drive, would have given. A photo saved in such a test always has the same name.
enum AccountUITestSeam {
    static var store: (any AccountTokenStore)? {
        guard DebugLaunchRoute.isUITestLaunch else { return nil }
        let kind = ProcessInfo.processInfo.environment["COMIC_UI_TEST_ACCOUNT"]
        return MemoryStore(kind == nil ? nil : tokens(owesCode: kind == "owesCode"))
    }

    /// A page that posts one answer, in place of the check's own.
    static var personCheckPage: String? {
        let answer: String
        switch ProcessInfo.processInfo.environment["COMIC_UI_TEST_PERSON_CHECK"] {
        case "passes": answer = #"token: "ui-test-check""#
        case "fails": answer = #"error: "failed""#
        default: return nil
        }
        return """
        <!doctype html><title>Check</title><script>
        window.webkit.messageHandlers.dsTurnstile.postMessage(
          {v: 1, t: "turnstile", action: "native_signin", \(answer)});
        </script>
        """
    }

    static var photo: Data? {
        guard DebugLaunchRoute.isUITestLaunch else { return nil }
        return ProcessInfo.processInfo.environment["COMIC_UI_TEST_PHOTO"].flatMap { Data(base64Encoded: $0) }
    }

    static var photoName: UUID? {
        photo == nil ? nil : UUID(uuidString: "0C7C7F5E-1A2B-4C3D-8E4F-5A6B7C8D9E0F")
    }

    private static func tokens(owesCode: Bool) -> AccountTokens {
        AccountTokens(
            access: Redacted("ui-test-access"), refresh: Redacted("ui-test-refresh"),
            expiresAt: Date().addingTimeInterval(24 * 60 * 60),
            user: AccountUser(id: "11111111-2222-4333-8444-555555555555", email: "mira@example.com",
                              username: "mira_draws", firstName: "Mira", lastName: "Vale", providers: ["email"],
                              factors: owesCode ? [.init(id: "factor-1")] : [])
        )
    }

    private final class MemoryStore: AccountTokenStore, @unchecked Sendable {
        private let lock = NSLock()
        private var tokens: AccountTokens?

        init(_ tokens: AccountTokens?) {
            self.tokens = tokens
        }

        func load() -> AccountTokens? {
            lock.lock(); defer { lock.unlock() }
            return tokens
        }

        func save(_ tokens: AccountTokens?) {
            lock.lock(); defer { lock.unlock() }
            self.tokens = tokens
        }
    }
}
#endif
