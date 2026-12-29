import Foundation

/// The line Read to me is on, kept on this device for as long as the reading lasts (§ 2.8). What is still there at the
/// next launch was cut short when the app was ended, and the voice comes back to it paused.
public struct KeptReading: Codable, Equatable, Sendable {
    public static let lasts: TimeInterval = 24 * 60 * 60
    static let key = "ComicStudio.readToMe.line"

    let comic: String
    let edition: String
    let line: String
    let at: Date

    func line(for comic: String, edition: String, now: Date) -> String? {
        guard self.comic == comic, self.edition == edition,
              (0..<Self.lasts).contains(now.timeIntervalSince(at)) else { return nil }
        return line
    }
}

/// Keeps that line, and answers the first comic opened after a launch with it. Any other comic lets it go.
public final class ReadingKeeper {
    private let defaults: UserDefaults
    /// Only the reading of an earlier run comes back: one of this run is still on, or was ended by the person.
    private var isFromEarlierRun: Bool

    public init(defaults: UserDefaults = .standard, bringsBack: Bool = true) {
        self.defaults = defaults
        isFromEarlierRun = bringsBack
    }

    public func keep(line: String, edition: String, of comic: String, now: Date) {
        isFromEarlierRun = false
        let reading = KeptReading(comic: comic, edition: edition, line: line, at: now)
        if let data = try? JSONEncoder().encode(reading) { defaults.set(data, forKey: KeptReading.key) }
    }

    /// The reading has ended.
    public func forget() {
        defaults.removeObject(forKey: KeptReading.key)
    }

    /// The line to come back to in `comic`; nil when there is none for it.
    public func line(for comic: String, edition: String, now: Date) -> String? {
        guard isFromEarlierRun else { return nil }
        isFromEarlierRun = false
        let kept = defaults.data(forKey: KeptReading.key).flatMap { try? JSONDecoder().decode(KeptReading.self, from: $0) }
        guard let line = kept?.line(for: comic, edition: edition, now: now) else {
            forget()
            return nil
        }
        return line
    }
}
