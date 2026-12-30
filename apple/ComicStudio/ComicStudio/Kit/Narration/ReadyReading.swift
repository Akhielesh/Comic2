import Foundation

/// Whether Read to me's bar opens with a comic, silent until Play (§ 5.9).
public struct ReadyReading: Equatable, Sendable {
    /// The author's choice, or a picture book.
    public var isMeantForIt: Bool
    /// This edition has words to read.
    public var hasWords: Bool
    /// VoiceOver reads the page itself, and with Switch Control every button is one more step to the page.
    public var usesVoiceOverOrSwitchControl: Bool
    /// Opened from Look inside, for one page.
    public var isGlance: Bool
    /// Another reading is here already: one that was asked for, or one that came back.
    public var isReading: Bool
    /// The person closed the bar in this comic before.
    public var wasClosed: Bool
    /// The page stays large enough beside the bar (`leavesRoom`).
    public var hasRoom: Bool

    public init(isMeantForIt: Bool, hasWords: Bool, usesVoiceOverOrSwitchControl: Bool, isGlance: Bool,
                isReading: Bool = false, wasClosed: Bool = false, hasRoom: Bool) {
        self.isMeantForIt = isMeantForIt
        self.hasWords = hasWords
        self.usesVoiceOverOrSwitchControl = usesVoiceOverOrSwitchControl
        self.isGlance = isGlance
        self.isReading = isReading
        self.wasClosed = wasClosed
        self.hasRoom = hasRoom
    }

    public var opens: Bool {
        isMeantForIt && hasWords && hasRoom
            && !usesVoiceOverOrSwitchControl && !isGlance && !isReading && !wasClosed
    }

    /// Nobody asked for the bar, so it may cost the page no more than a tenth of its width, unless the page stays large
    /// all the same, as on an iPad. `width` and `height` are the page's room without the bar.
    public static func leavesRoom(width: Double, height: Double, bar: Double, pageAspect: Double) -> Bool {
        guard width > 0, height > bar, pageAspect > 0 else { return false }
        let alone = min(width, height * pageAspect)
        let beside = min(width, (height - bar) * pageAspect)
        return beside >= alone * 0.9 || min(beside, beside / pageAspect) >= 360
    }
}

/// The comics in which the person has closed that bar, so it does not open there by itself again. For a comic of the
/// Library that stays on this device until the reading history is cleared. For any other it is forgotten with the app.
public final class ClosedReadings {
    static let key = "ComicStudio.readToMe.closed"
    /// The oldest go first.
    static let most = 200

    private let defaults: UserDefaults?
    private var passing: Set<String> = []

    /// Without `defaults` nothing stays on this device.
    public init(defaults: UserDefaults?) {
        self.defaults = defaults
    }

    public var isEmpty: Bool { passing.isEmpty && kept.isEmpty }

    public func contains(_ comic: String) -> Bool {
        passing.contains(comic) || kept.contains(comic)
    }

    public func note(_ comic: String, isKept: Bool) {
        guard isKept, let defaults else {
            passing.insert(comic)
            return
        }
        defaults.set(Array((kept.filter { $0 != comic } + [comic]).suffix(Self.most)), forKey: Self.key)
    }

    public func forget() {
        passing = []
        defaults?.removeObject(forKey: Self.key)
    }

    /// This comic leaves nothing behind on this device.
    func forget(_ comic: String) {
        let others = kept.filter { $0 != comic }
        guard others.count < kept.count else { return }
        if others.isEmpty { defaults?.removeObject(forKey: Self.key) } else { defaults?.set(others, forKey: Self.key) }
    }

    private var kept: [String] { defaults?.stringArray(forKey: Self.key) ?? [] }
}
