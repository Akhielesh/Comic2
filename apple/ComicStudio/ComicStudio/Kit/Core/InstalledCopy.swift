import Foundation

/// How long a copy that somebody installed from their own Mac goes on opening. Apple writes the date in the permission
/// the app carries (`embedded.mobileprovision`); a copy signed with a free Apple Account opens for 7 days.
public struct InstalledCopy: Sendable, Equatable {
    /// How long before the end the Library starts to say so.
    static let notice: TimeInterval = 48 * 60 * 60

    public let opensUntil: Date

    /// This copy; nil for a build from the App Store or TestFlight, which opens for as long as it is there.
    public static let current: InstalledCopy? = {
        guard AppCapabilities.current.isPersonal,
              let file = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
              let permission = try? Data(contentsOf: file) else { return nil }
        return InstalledCopy(permission: permission)
    }()

    public init(opensUntil: Date) {
        self.opensUntil = opensUntil
    }

    /// Reads the date from the permission: a signed message with a property list in the middle of its bytes.
    public init?(permission: Data) {
        guard let start = permission.range(of: Data("<plist".utf8))?.lowerBound,
              let end = permission.range(of: Data("</plist>".utf8), in: start..<permission.endIndex)?.upperBound,
              let list = try? PropertyListSerialization.propertyList(from: permission.subdata(in: start..<end),
                                                                     options: [], format: nil),
              let date = (list as? [String: Any])?["ExpirationDate"] as? Date else { return nil }
        self.init(opensUntil: date)
    }

    /// For Account, under the version: "Opens until Friday, January 9."
    public func line(at now: Date, timeZone: TimeZone = .current) -> String {
        guard now <= opensUntil else { return "Won’t open again once it’s closed." }
        return "Opens until \(day("EEEE, MMMM d", timeZone))."
    }

    /// For the Library, in the last two days: "This copy opens until Friday. Install it again from your Mac."
    /// An app that is still open after its last day names no day: "until Friday" would then promise the next one.
    public func notice(at now: Date, timeZone: TimeZone = .current) -> String? {
        guard opensUntil.timeIntervalSince(now) <= Self.notice else { return nil }
        guard now <= opensUntil else {
            return "This copy won’t open again once it’s closed. Install it again from your Mac."
        }
        return "This copy opens until \(day("EEEE", timeZone)). Install it again from your Mac."
    }

    private func day(_ format: String, _ timeZone: TimeZone) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US")
        formatter.timeZone = timeZone
        formatter.dateFormat = format
        return formatter.string(from: opensUntil)
    }
}
