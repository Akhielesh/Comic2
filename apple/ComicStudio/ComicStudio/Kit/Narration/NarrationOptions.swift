import Foundation

/// The reading speeds, the web's three.
public enum NarrationSpeed: Double, Equatable, Hashable, Sendable, CaseIterable, Identifiable {
    case slower = 0.75
    case normal = 1
    case faster = 1.25

    public var id: Double { rawValue }

    public var label: String {
        switch self {
        case .slower: return "0.75×"
        case .normal: return "1×"
        case .faster: return "1.25×"
        }
    }

    /// The nearest of the three: a stored value from another version, or a rate a car or headset asks for.
    public init(nearest value: Double) {
        guard value.isFinite, value > 0 else {
            self = .normal
            return
        }
        self = Self.allCases.min { abs($0.rawValue - value) < abs($1.rawValue - value) } ?? .normal
    }

    public var quicker: NarrationSpeed { self == .slower ? .normal : .faster }
    public var calmer: NarrationSpeed { self == .faster ? .normal : .slower }
}

/// Stops the reading by itself at bedtime. A timed one lets the line being read finish, so it is only looked at between
/// lines and needs no clock of its own.
public struct NarrationSleepTimer: Equatable, Sendable {
    public enum Choice: Equatable, Hashable, Sendable, Identifiable {
        case off, endOfPage, minutes(Int)

        public static let all: [Choice] = [.off, .endOfPage, .minutes(5), .minutes(10), .minutes(15), .minutes(30)]

        public var id: Self { self }

        public var label: String {
            switch self {
            case .off: return "Off"
            case .endOfPage: return "Stop after this page"
            case .minutes(let count): return count == 1 ? "In 1 minute" : "In \(count) minutes"
            }
        }
    }

    public let choice: Choice
    private let deadline: Date?

    public static let off = NarrationSleepTimer(.off, now: .distantPast)

    public init(_ choice: Choice, now: Date) {
        self.choice = choice
        if case .minutes(let count) = choice {
            deadline = now.addingTimeInterval(Double(count) * 60)
        } else {
            deadline = nil
        }
    }

    public var isOn: Bool { choice != .off }

    func isDue(now: Date, endsPage: Bool) -> Bool {
        switch choice {
        case .off: return false
        case .endOfPage: return endsPage
        case .minutes: return deadline.map { now >= $0 } ?? false
        }
    }
}

/// Why nothing can be read, in the words the reader shows.
public enum NarrationProblem: Equatable, Sendable {
    case noVoice(language: String)
    case noAudio

    public var title: String {
        switch self {
        case .noVoice(let language): return "No voice for \(Self.name(of: language))"
        case .noAudio: return "Couldn’t play the reading"
        }
    }

    public var message: String { message(settings: VoiceSettings.path()) }

    func message(settings: String) -> String {
        switch self {
        case .noVoice(let language):
            let name = Self.name(of: language)
            return "This device has no voice for \(name). Add a \(name) voice in \(settings)."
        case .noAudio:
            return "Another app or a call may be using the sound. Try again in a moment."
        }
    }

    /// English, like the rest of the app's words.
    static func name(of language: String) -> String {
        let english = Locale(identifier: "en")
        return english.localizedString(forIdentifier: language) ?? english.localizedString(forLanguageCode: language) ?? language
    }
}
