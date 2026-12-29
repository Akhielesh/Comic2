import Foundation

/// How much of what DreamStream pays for is still there, as a share. The answer is read by the web header meter's rules
/// (`services/usageAllowance.ts`). Its other facts are not decoded, so nothing here can hold an amount of money.
public struct UsageLeft: Sendable, Equatable {
    /// From 0 to 100.
    public let percent: Double
    /// Comic pages it is still good for, rounded by the server; nil when the answer does not say.
    public let pages: UsagePages?
    /// When it comes back. Most accounts' usage does not come back on its own.
    public let resetsAt: Date?

    public init(percent: Double, pages: UsagePages? = nil, resetsAt: Date? = nil) {
        self.percent = percent
        self.pages = pages
        self.resetsAt = resetsAt
    }
}

public struct UsagePages: Sendable, Equatable {
    public let standard: Int
    public let draft: Int

    public init(standard: Int, draft: Int) {
        self.standard = standard
        self.draft = draft
    }
}

/// Who pays for the person's drawings and, on DreamStream's allowance, how much is left (EXPERIENCE § 8.9).
public enum UsageStanding: Sendable, Equatable {
    /// The person's own key pays, whoever they are.
    case ownKey
    /// An admin. The app shows no figure; the Studio's Settings have them.
    case onTheWeb
    /// On DreamStream's allowance, without a limit.
    case noLimit(isYoung: Bool)
    case left(UsageLeft, isYoung: Bool)
}

/// `GET /api/usage/allowance`.
struct UsageAllowance: Decodable {
    let hasLimit: Bool
    let left: UsageLeft

    private enum Key: String, CodingKey {
        case enabled, governed, pctLeft, pctUsed, exhausted, resetsAt, friendlyUnits
    }

    private enum UnitsKey: String, CodingKey { case standardPages, draftPages }

    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: Key.self)
        func share(_ key: Key) -> Double? {
            (try? values.decodeIfPresent(Double.self, forKey: key)).map { min(100, max(0, $0)) }
        }
        func unreadable(_ key: Key) -> DecodingError {
            .dataCorruptedError(forKey: key, in: values, debugDescription: "No usage to show.")
        }
        hasLimit = (try? values.decodeIfPresent(Bool.self, forKey: .governed)) != false
        // With a limit, not enabled means the server could not read the usage: the 100 percent it still sends is not
        // true. Without one, it means nothing is being counted, and that is an answer.
        let isEnabled = (try? values.decodeIfPresent(Bool.self, forKey: .enabled)) != false
        guard isEnabled || !hasLimit else { throw unreadable(.enabled) }
        let used = share(.pctUsed)
        guard let left = share(.pctLeft) ?? used.map({ ((100 - $0) * 10).rounded() / 10 }) else {
            throw unreadable(.pctLeft)
        }
        let isUsedUp = (try? values.decodeIfPresent(Bool.self, forKey: .exhausted)) == true || (used ?? 0) >= 100
        self.left = UsageLeft(
            percent: isUsedUp ? 0 : left,
            pages: Self.pages(in: values),
            resetsAt: (try? values.decodeIfPresent(String.self, forKey: .resetsAt)).flatMap(ServerDate.read)
        )
    }

    private static func pages(in values: KeyedDecodingContainer<Key>) -> UsagePages? {
        guard let units = try? values.nestedContainer(keyedBy: UnitsKey.self, forKey: .friendlyUnits) else { return nil }
        func count(_ key: UnitsKey) -> Int? {
            (try? units.decodeIfPresent(Double.self, forKey: key)).map { Int(min(1_000_000, max(0, $0))) }
        }
        guard let standard = count(.standardPages), let draft = count(.draftPages) else { return nil }
        return UsagePages(standard: standard, draft: draft)
    }
}

extension SignedInAPI {
    /// Who pays comes first: the usage is asked for only when there is a figure to show.
    public func usage() async throws -> UsageStanding {
        let caps = try await caps()
        if caps.usesOwnKey { return .ownKey }
        if caps.isAdmin { return .onTheWeb }
        let allowance: UsageAllowance = try await read { Self.apiRequest("usage/allowance", access: $0.access) }
        return allowance.hasLimit ? .left(allowance.left, isYoung: caps.isYoungCreator)
            : .noLimit(isYoung: caps.isYoungCreator)
    }
}

/// When the usage is read: never on a timer, and not again within the web meter's own limits.
public enum UsageMoment: Sendable, CaseIterable {
    /// The Account sheet or the Usage page opened.
    case opened
    case cameBack
    /// The person pulled, or tapped Try again.
    case asked

    var fresh: TimeInterval {
        switch self {
        case .opened: return 30
        case .cameBack: return 60
        case .asked: return 0
        }
    }
}

/// What the app remembers of the usage: one person's, for as long as the app runs, never on the device's storage.
public struct UsageMemory: Sendable, Equatable {
    public private(set) var person: String?
    public private(set) var standing: UsageStanding?
    /// When `standing` was read.
    public private(set) var readAt: Date?
    /// The last read got no answer. What was there stays.
    public private(set) var hasFailed = false

    public init(person: String? = nil) {
        self.person = person
    }

    public func isDue(_ moment: UsageMoment, now: Date) -> Bool {
        guard let readAt, !hasFailed else { return true }
        let age = now.timeIntervalSince(readAt)
        return age < 0 || age >= moment.fresh
    }

    /// Takes an answer, or nil for a read that failed. One for somebody else is dropped.
    public mutating func take(_ answer: UsageStanding?, for person: String, at now: Date) {
        guard person == self.person else { return }
        hasFailed = answer == nil
        guard let answer else { return }
        standing = answer
        readAt = now
    }
}
