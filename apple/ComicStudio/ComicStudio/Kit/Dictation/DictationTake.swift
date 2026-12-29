import Foundation

/// What a take of dictation tells the page (`dictate`, docs/ios/README.md § 3.4).
public enum DictationAnswer: Equatable, Sendable {
    /// They go in at the caret; nothing is sent by itself.
    case words(String)
    /// The page says that it did not catch anything, and its mic can be tapped again.
    case nothingHeard
    /// Quiet: the page says nothing.
    case cancelled
    /// The page says what to allow in Settings, and asks again at the next tap.
    case denied
    /// The page says dictation is not available here, and does not ask again until it loads anew.
    case unavailable
}

/// One take of dictation as a state machine (EXPERIENCE § 6.6 and 6.7): what ends it, and with which answer. It does
/// nothing itself; `StudioDictation` carries out its steps and tells it what happens. It answers once.
public struct DictationTake: Equatable, Sendable {
    public enum Ending: CaseIterable, Sendable {
        /// The person tapped Done.
        case done
        /// The person swiped the panel away or tapped beside it. Words already heard are not thrown away for that.
        case closed
        /// The person tapped Cancel.
        case cancelled
        /// Nothing was said for a long while.
        case quiet
        /// The page waits five minutes for its answer; this comes a little before.
        case timeUp
        /// As much is said as the page takes.
        case full
        case background
        /// A call, or another app that took the sound.
        case interrupted
        /// The microphone in use went away.
        case inputLost
        /// The workspace closed, or its page is gone: nobody waits for the words.
        case abandoned
        /// The person said no to the microphone or to speech recognition, now or before.
        case refused
        /// No language of the person's is recognised on this device, or the device does not allow it.
        case unsupported
        /// There is no microphone.
        case noMicrophone
        /// The microphone does not open: a call has it, say.
        case microphoneBusy
        /// The recogniser gives up as soon as it starts.
        case recognitionFailed
        /// Siri and Dictation are off in Settings, and the recogniser with them.
        case turnedOff
    }

    public enum Step: Equatable, Sendable {
        case goOn
        /// The microphone closes; the recogniser may still finish the last words (`lastWordsCame`).
        case awaitLastWords
        case answer(DictationAnswer)
    }

    private enum Phase: Equatable, Sendable {
        /// Finding a language, asking permission, opening the microphone.
        case preparing
        case listening
        case finishing(Ending)
        case over
    }

    /// The page gives up after 300 s.
    static let longest = 285.0
    /// As long as the keyboard's own dictation waits, so thinking about the next sentence does not end a take.
    public static let longestQuiet = 30.0
    /// How long the last words may take after the microphone closed.
    public static let patience = 2.0
    /// A recogniser that ends this soon with nothing heard did not run. One that does it twice will not.
    static let falseStart = 1.0

    public private(set) var words = DictationWords()
    private let asked: Date
    private let longestQuiet: Double
    private var phase = Phase.preparing
    /// When something was last heard; before that, when listening began.
    private var lastHeard = Date.distantPast
    private var recognitionBegan = Date.distantPast
    private var heardInRecognition = false
    private var falseStarts = 0

    public init(asked: Date, longestQuiet: Double = DictationTake.longestQuiet) {
        self.asked = asked
        self.longestQuiet = longestQuiet
    }

    public var isListening: Bool { phase == .listening }

    // MARK: What happens

    public mutating func microphoneOpened(at now: Date) {
        guard phase == .preparing else { return }
        phase = .listening
        lastHeard = now
        recognitionBegan = now
    }

    public mutating func heard(_ result: String, at now: Date, endsUtterance: Bool = false) -> Step {
        guard phase != .over else { return .goOn }
        let before = words
        words.hear(result, at: now, endsUtterance: endsUtterance)
        if words.text != before.text {
            lastHeard = now
            heardInRecognition = true
            falseStarts = 0
        }
        return isListening && words.isFull ? end(.full) : .goOn
    }

    /// Another recognition takes over: another language, or another microphone.
    public mutating func recognitionChanged(at now: Date) {
        words.settle()
        recognitionBegan = now
        heardInRecognition = false
    }

    /// The recogniser ended by itself. With the microphone open it is started again (`.goOn`), and the words stay.
    public mutating func recognitionEnded(at now: Date) -> Step {
        switch phase {
        case .preparing, .over:
            return .goOn
        case .finishing:
            return lastWordsCame()
        case .listening:
            if !heardInRecognition, now.timeIntervalSince(recognitionBegan) < Self.falseStart { falseStarts += 1 }
            if falseStarts >= 2 { return end(.recognitionFailed) }
            recognitionChanged(at: now)
            return .goOn
        }
    }

    // MARK: Time

    /// How long until `timesUp` is worth asking again.
    public func wait(from now: Date) -> Double {
        var end = asked.addingTimeInterval(Self.longest)
        if isListening { end = min(end, lastHeard.addingTimeInterval(longestQuiet)) }
        return max(0.05, end.timeIntervalSince(now))
    }

    public func timesUp(at now: Date) -> Ending? {
        guard phase == .preparing || phase == .listening else { return nil }
        if now.timeIntervalSince(asked) >= Self.longest { return .timeUp }
        if isListening, now.timeIntervalSince(lastHeard) >= longestQuiet { return .quiet }
        return nil
    }

    // MARK: The end

    public mutating func end(_ ending: Ending) -> Step {
        switch phase {
        case .over:
            return .goOn
        case .finishing(let first):
            // It is ending already. Only what cannot wait for the last words ends it now.
            guard !ending.waitsForLastWords else { return .goOn }
            return finish(ending.isGivenUp ? ending : first)
        case .listening where ending.waitsForLastWords:
            phase = .finishing(ending)
            return .awaitLastWords
        case .preparing, .listening:
            return finish(ending)
        }
    }

    /// The recogniser is done with the sound it had, or took too long over it.
    public mutating func lastWordsCame() -> Step {
        guard case .finishing(let ending) = phase else { return .goOn }
        return finish(ending)
    }

    private mutating func finish(_ ending: Ending) -> Step {
        phase = .over
        return .answer(answer(to: ending))
    }

    private func answer(to ending: Ending) -> DictationAnswer {
        switch ending {
        case .cancelled, .abandoned: return .cancelled
        case .refused: return .denied
        case .unsupported, .noMicrophone: return .unavailable
        default: break
        }
        guard words.isEmpty else { return .words(words.handedOver()) }
        switch ending {
        // Something else came between: not an error, and nothing to say (§ 6.7).
        case .closed, .background, .interrupted, .inputLost: return .cancelled
        // The app says it itself (`notice`), and the page's mic can be tapped again.
        case .microphoneBusy, .turnedOff: return .cancelled
        case .recognitionFailed: return .unavailable
        default: return .nothingHeard
        }
    }
}

extension DictationTake.Ending {
    /// Whether the app is still there to wait a moment for the recogniser's last words.
    var waitsForLastWords: Bool {
        switch self {
        case .done, .closed, .quiet, .timeUp, .full, .interrupted, .inputLost: return true
        // In the background the app may stop at any moment: the words heard so far go at once.
        case .cancelled, .background, .abandoned, .refused, .unsupported, .noMicrophone, .microphoneBusy,
             .recognitionFailed, .turnedOff: return false
        }
    }

    /// What the app says itself when a take could not begin: the page has no words for it.
    var notice: String? {
        switch self {
        case .microphoneBusy:
            return "The microphone isn’t free right now. If you’re on a call, try again when it ends, or type instead."
        case .turnedOff:
            return "Dictation is off. Turn on Enable Dictation in Settings, under General and Keyboard."
        default:
            return nil
        }
    }

    /// Nobody wants the words any more.
    var isGivenUp: Bool { self == .cancelled || self == .abandoned }
}
