import Foundation

/// What Delete my account, the last row of Account, can do now (EXPERIENCE § 4.6.23).
public enum DeletionOffer: Sendable, Equatable {
    case ready
    /// There is no answer: no connection, or the server did not say.
    case unknown
    /// The server cannot do it yet, so support does.
    case notYet

    /// Nil is no answer. An account that is set to be deleted already can be: the sheet says until when it can be kept.
    public init(_ answer: AccountDeletion?) {
        guard let answer else {
            self = .unknown
            return
        }
        self = answer.isAvailable || answer.needsAnswer ? .ready : .notYet
    }

    /// The server's own words, in two parts.
    public static let notYetTitle = "Deleting an account isn’t available yet."
    public static let notYetDetail = "Contact support and we’ll do it for you."
}

/// Whether the account is in its 30 days before deletion, and the web's words for it (`shared/accountDeletion.ts`).
public struct AccountDeletion: Sendable, Equatable, Decodable {
    public enum State: String, Sendable, Decodable {
        case none, scheduled, purging
    }

    /// Whether this account can delete itself from Settings.
    public let isAvailable: Bool
    public let state: State
    public let purgeAfter: Date?
    /// Old public comics that stay private even when the account is kept.
    public let keptPrivate: Int
    /// A plan ended meanwhile (the answer to Keep my account only).
    public let planEnded: Bool

    public init(isAvailable: Bool = true, state: State, purgeAfter: Date? = nil, keptPrivate: Int = 0,
                planEnded: Bool = false) {
        self.isAvailable = isAvailable
        self.state = state
        self.purgeAfter = purgeAfter
        self.keptPrivate = keptPrivate
        self.planEnded = planEnded
    }

    private enum Key: String, CodingKey {
        case available, state, purgeAfter, keptPrivate, planEnded
    }

    public init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: Key.self)
        let date = (try? values.decodeIfPresent(String.self, forKey: .purgeAfter)).flatMap(ServerDate.read)
        let state = try values.decode(State.self, forKey: .state)
        self.init(
            isAvailable: (try? values.decodeIfPresent(Bool.self, forKey: .available)) ?? false,
            // Without its date the state cannot be told to the person, so it reads as none, as on the web.
            state: date == nil ? .none : state,
            purgeAfter: date,
            keptPrivate: max(0, (try? values.decodeIfPresent(Int.self, forKey: .keptPrivate)) ?? 0),
            planEnded: (try? values.decodeIfPresent(Bool.self, forKey: .planEnded)) ?? false
        )
    }

    /// Whether the welcome-back screen has something to ask or say.
    public var needsAnswer: Bool { state != .none }

    public var title: String {
        state == .purging ? "Your account is being deleted" : "Your account is set to be deleted on \(dateWords)"
    }

    public var message: String {
        guard state != .purging else {
            return "The 30 days have passed and the permanent deletion has begun, so it can’t be stopped now."
        }
        var classic = ""
        if keptPrivate == 1 {
            classic = " Your classic comic that anyone with the link could read stays private."
        } else if keptPrivate > 1 {
            classic = " Your \(keptPrivate) classic comics that anyone with the link could read stay private."
        }
        return "Keep it and your comics, share links and Library listings come back as they were.\(classic) "
            + "Or continue, and it’s deleted for good on that day."
    }

    public static let keptTitle = "Your account is staying"

    public var keptMessage: String {
        let base = "Your comics, share links and Library listings are back as they were."
        return planEnded
            ? base + " Your plan ended while your account was set to be deleted; you can choose a plan again any time."
            : base
    }

    private var dateWords: String { purgeAfter.map { Self.day($0) } ?? "a day soon" }

    /// The day in UTC, the day the server counts by: "January 9, 2027".
    public static func day(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US")
        formatter.timeZone = TimeZone(identifier: "UTC")
        formatter.dateFormat = "MMMM d, yyyy"
        return formatter.string(from: date)
    }

    // MARK: Right after asking

    /// Days between asking and the permanent deletion.
    public static let graceDays = 30

    /// When an account asked for now would be deleted for good. The server's answer has the real time.
    static func due(askedAt date: Date) -> Date {
        date.addingTimeInterval(TimeInterval(graceDays) * 86_400)
    }

    public static func day(askedAt date: Date) -> String { day(due(askedAt: date)) }

    /// For the signed-out screens: asking ends every session of the account.
    public var signedOutNotice: String {
        state == .purging ? title + "."
            : "Your account is set to be deleted. Sign back in before \(dateWords) to keep it."
    }

    /// The same when the answer was lost and the session is over, as it is after a deletion. Only signing in tells.
    public static func uncertainNotice(day: String) -> String {
        "Your account may be set to be deleted. Sign back in before \(day) to find out, and to keep it."
    }
}
