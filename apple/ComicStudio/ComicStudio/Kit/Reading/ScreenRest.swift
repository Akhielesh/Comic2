import Foundation

/// How long an open comic keeps the screen lit (§ 5.1): as long as Read to me plays, and for ten minutes after the last
/// sign of a person. After the sleep timer, the end of the book or a pause nobody comes back to, the device dims it as
/// it always does.
///
/// Every `now` is seconds on one clock that never goes back.
public struct ScreenRest: Equatable, Sendable {
    /// Long enough for the fullest page. Every touch begins it again.
    public static let quiet = 600.0
    /// The switch in Reader settings, in a sentence.
    public static let words = "The screen stays on while you read or listen, and rests after ten quiet minutes."
    /// VoiceOver finds its place again by itself after a page the voice has turned.
    static let settling = 2.0

    /// The person wants it, and has the comic in front of them.
    public private(set) var isOn = false
    public private(set) var isPlaying = false
    private var lastSign: Double
    private var turnedByVoice: Double?

    public init(now: Double) {
        lastSign = now
    }

    // MARK: Signs of a person

    /// A touch, a key, or the reading paused by hand.
    public mutating func sign(at now: Double) {
        lastSign = max(lastSign, now)
    }

    /// A page the voice turns says nothing about who is there.
    public mutating func turned(by source: ReaderTurnSource, at now: Double) {
        if source == .narration { turnedByVoice = now } else { sign(at: now) }
    }

    /// VoiceOver or Switch Control has gone to something else on the screen.
    public mutating func focusMoved(at now: Double) {
        if let turnedByVoice, now - turnedByVoice < Self.settling { return }
        sign(at: now)
    }

    // MARK: What else counts

    /// Coming to the comic, or back to it, is a sign as well.
    public mutating func isWanted(_ isOn: Bool, at now: Double) {
        if isOn, !self.isOn { sign(at: now) }
        self.isOn = isOn
    }

    public mutating func reads(_ isPlaying: Bool) {
        self.isPlaying = isPlaying
    }

    // MARK: The screen

    public func holds(at now: Double) -> Bool {
        isOn && (isPlaying || now - lastSign < Self.quiet)
    }

    /// How long until it may let go, unless a sign comes meanwhile; nil where nothing ends by itself.
    public func wait(from now: Double) -> Double? {
        holds(at: now) && !isPlaying ? lastSign + Self.quiet - now : nil
    }
}
