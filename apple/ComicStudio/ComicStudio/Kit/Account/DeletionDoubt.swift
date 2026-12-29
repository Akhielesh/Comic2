import Foundation

/// A deletion that was asked for here and never answered. It is kept outside the sheet, so closing the sheet or leaving
/// the app does not forget it: the next try looks before it asks, and the signed-out screens can name the day.
public struct DeletionDoubt: @unchecked Sendable {
    /// Whose account it is and when it would be deleted for good. Nothing in it is secret.
    public struct Request: Sendable, Equatable {
        public let account: String
        public let due: Date

        /// For the signed-out screens: a deletion ends the session, though something else can have too.
        public var notice: String { AccountDeletion.uncertainNotice(day: AccountDeletion.day(due)) }
    }

    private static let key = "account.deletionAsked"

    /// Safe to use from any thread.
    private let settings: UserDefaults
    private let now: @Sendable () -> Date

    public init(settings: UserDefaults = .standard, now: @escaping @Sendable () -> Date = { Date() }) {
        self.settings = settings
        self.now = now
    }

    /// Nil once the day has passed: there is nothing left to come back to.
    public var request: Request? {
        guard let kept = settings.dictionary(forKey: Self.key), let account = kept["account"] as? String,
              let due = kept["due"] as? Double else { return nil }
        let request = Request(account: account, due: Date(timeIntervalSince1970: due))
        return request.due > now() ? request : nil
    }

    public func request(of account: String?) -> Request? {
        guard let request, request.account == account else { return nil }
        return request
    }

    /// Kept before the request is sent, because the app can be closed before its answer.
    func begin(_ account: String) -> Request? {
        let due = AccountDeletion.due(askedAt: now())
        settings.set(["account": account, "due": due.timeIntervalSince1970] as [String: Any], forKey: Self.key)
        return request
    }

    /// It is known what became of `request`. A newer one stays: an answer from before it says nothing of it.
    public func settle(_ request: Request?) {
        if let request, request == self.request { forget() }
    }

    public func forget() {
        settings.removeObject(forKey: Self.key)
    }
}
