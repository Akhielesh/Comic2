import Foundation

/// What only some accounts lose (`GET /api/account/deletion?details=1`). Read one field at a time, as on the web: an odd
/// value costs that line and never the sheet.
public struct DeletionDetails: Sendable, Equatable, Decodable {
    /// A plan renews today.
    public let hasPlan: Bool
    /// Stream Studio nurseries the person owns.
    public let nurseries: Int
    /// Classic comics that anyone with the link can read today.
    public let classicComics: Int

    public init(hasPlan: Bool = false, nurseries: Int = 0, classicComics: Int = 0) {
        self.hasPlan = hasPlan
        self.nurseries = nurseries
        self.classicComics = classicComics
    }

    private enum Key: String, CodingKey { case paidPlan, nurseries, classicPublic }

    public init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: Key.self)
        func count(_ key: Key) -> Int {
            guard let number = try? values.decodeIfPresent(Double.self, forKey: key), number > 0 else { return 0 }
            return Int(min(number, 1_000_000))
        }
        self.init(hasPlan: (try? values.decodeIfPresent(Bool.self, forKey: .paidPlan)) == true,
                  nurseries: count(.nurseries), classicComics: count(.classicPublic))
    }
}

/// What the Delete my account sheet says: the web's words (`deletionCopy` in `shared/accountDeletion.ts`), which a test
/// compares. Everyone hears the same truth, young creators in shorter words. There are no amounts in it.
public struct DeletionWords: Sendable, Equatable {
    /// Young creators only, and the first thing they read.
    public let askFirst: String?
    public let atOnce: String
    public let goesLead: String
    /// What goes. The lines that only this account needs come last.
    public let goes: [String]
    public let grace: String
    public let kept: String

    public static let confirmWord = "DELETE"
    public static let confirmLabel = "Type \(confirmWord) to confirm"
    public static let confirm = "Delete my account"
    public static let needsConnection = "Deleting needs a connection."

    /// `day` is when the account would be deleted for good (`AccountDeletion.day(askedAt:)`).
    public init(isYoung: Bool, day: String, details: DeletionDetails = DeletionDetails()) {
        let also = Self.also(isYoung: isYoung, details)
        if isYoung {
            askFirst = "Ask a grown-up before you do this."
            atOnce = "You’ll be signed out, and your shared comics are hidden straight away."
            goesLead = "This takes away:"
            goes = [
                "All your comics, drawings and photos",
                "Your chats with the Director",
                "Links you shared, and your comics in the Library",
                "What’s left of your allowance"
            ] + also
            grace = "Changed your mind? Sign back in before \(day) and choose Keep my account. "
                + "After that, everything is gone for good."
            kept = "We only keep what the law asks us to keep. It never has your comics or your words in it."
        } else {
            askFirst = nil
            atOnce = "You’ll be signed out everywhere, and your public comics and share links stop working right away."
            goesLead = "Deleting your account removes everything in it, in every studio:"
            goes = [
                "Every comic, drawing, photo and upload",
                "Your chats and the Director’s history",
                "Your share links and your comics in the Library",
                "Your usage history and whatever is left of your allowance or credit"
            ] + also
            grace = "To cancel, sign back in within \(AccountDeletion.graceDays) days and choose Keep my account. "
                + "On \(day) the account is deleted for good and can’t be brought back."
            kept = "We keep only what the law or payments require: receipts held by our payment processor, "
                + "safety records that no longer name you, and your address if you unsubscribed from our emails, "
                + "so we never write to it again. None of it holds your comics or anything you wrote."
        }
    }

    private static func also(isYoung: Bool, _ details: DeletionDetails) -> [String] {
        var lines: [String] = []
        if details.hasPlan {
            lines.append(isYoung ? "Your plan stops. Nobody is charged for it again."
                         : "Your plan stops renewing today. You won’t be charged again.")
        }
        switch details.nurseries {
        case 0: break
        case 1: lines.append("The Stream Studio nursery you own closes for everyone in it.")
        case let count: lines.append("The \(count) Stream Studio nurseries you own close for everyone in them.")
        }
        switch (details.classicComics, isYoung) {
        case (0, _): break
        case (1, true):
            lines.append("Your old comic that anyone could read stays private, even if you keep your account.")
        case (1, false):
            lines.append("Your classic comic that anyone with the link can read becomes private for good, "
                         + "even if you keep your account.")
        case (let count, true):
            lines.append("Your \(count) old comics that anyone could read stay private, even if you keep your account.")
        case (let count, false):
            lines.append("Your \(count) classic comics that anyone with the link can read become private for good, "
                         + "even if you keep your account.")
        }
        return lines
    }

    /// The web's rule (`isDeletionConfirmed`), which the server applies again: any case, any width (a Japanese, Chinese
    /// or Korean keyboard types ＤＥＬＥＴＥ), and spaces around it.
    public static func isConfirmed(_ typed: String) -> Bool {
        typed.precomposedStringWithCompatibilityMapping.trimmingCharacters(in: spaces).uppercased() == confirmWord
    }

    /// What JavaScript trims, once the other spaces have been folded to the plain one. Foundation's own set differs.
    private static let spaces = CharacterSet(charactersIn: "\t\n\u{0B}\u{0C}\r \u{1680}\u{2028}\u{2029}\u{FEFF}")
}
