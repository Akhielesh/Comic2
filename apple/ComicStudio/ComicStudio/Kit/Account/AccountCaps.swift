import Foundation

/// What the server says of the person's account, for the words the account pages use (EXPERIENCE § 8.9). The app never
/// guesses these and never shows an amount of money.
public struct AccountCaps: Sendable, Equatable, Decodable {
    /// An under-13 account: shorter words, and "Ask a grown-up" first.
    public let isYoungCreator: Bool
    /// Drawings run on the person's own key.
    public let usesOwnKey: Bool
    public let isAdmin: Bool

    private enum Key: String, CodingKey { case caps }
    private enum CapsKey: String, CodingKey { case youngCreator, byok, admin }

    public init(isYoungCreator: Bool = false, usesOwnKey: Bool = false, isAdmin: Bool = false) {
        self.isYoungCreator = isYoungCreator
        self.usesOwnKey = usesOwnKey
        self.isAdmin = isAdmin
    }

    public init(from decoder: Decoder) throws {
        let caps = try decoder.container(keyedBy: Key.self).nestedContainer(keyedBy: CapsKey.self, forKey: .caps)
        func says(_ key: CapsKey) -> Bool { (try? caps.decodeIfPresent(Bool.self, forKey: key)) == true }
        self.init(isYoungCreator: says(.youngCreator), usesOwnKey: says(.byok), isAdmin: says(.admin))
    }
}

extension SignedInAPI {
    public func caps() async throws -> AccountCaps {
        try await read { Self.apiRequest("comic/caps", access: $0.access) }
    }
}
