import Foundation

/// What the reader points out to somebody new, in this order. The names are stored.
public enum ReaderHint: String, CaseIterable, Sendable {
    /// A tap in the middle of the page hides the controls and brings them back.
    case middleTap
    /// A double tap looks closer at a panel.
    case doubleTap
}

/// Each tip is shown once in a person's life, and one in a visit at most. A gesture the person already uses is never
/// pointed out.
public struct ReaderHints: Equatable, Sendable {
    private var known: Set<ReaderHint>

    /// What this device remembers: the names of the known ones, with spaces between them.
    public init(stored: String) {
        known = Set(stored.split(separator: " ").compactMap { ReaderHint(rawValue: String($0)) })
    }

    public var stored: String {
        ReaderHint.allCases.filter(known.contains).map(\.rawValue).joined(separator: " ")
    }

    public var next: ReaderHint? { ReaderHint.allCases.first { !known.contains($0) } }

    /// False when it was known already.
    public mutating func know(_ hint: ReaderHint) -> Bool {
        known.insert(hint).inserted
    }

    /// What is on the reader's screen, as far as a tip cares.
    public struct Moment: Equatable, Sendable {
        /// The tip stands on the controls, so it shows and goes with them.
        public var showsControls: Bool
        /// VoiceOver or Switch Control is on: the controls never hide, and a tap means something else.
        public var controlsStay: Bool
        /// A sheet or the transcript is open.
        public var isCovered: Bool
        public var isReadingAloud: Bool
        /// Every page shown is its artwork: not the End card, nor a page with words or buttons in the art's place.
        public var showsArt: Bool
        /// A double tap would bring something closer here.
        public var comesCloser: Bool

        public init(showsControls: Bool, controlsStay: Bool, isCovered: Bool, isReadingAloud: Bool, showsArt: Bool,
                    comesCloser: Bool = true) {
            self.showsControls = showsControls
            self.controlsStay = controlsStay
            self.isCovered = isCovered
            self.isReadingAloud = isReadingAloud
            self.showsArt = showsArt
            self.comesCloser = comesCloser
        }

        public var isCalm: Bool { showsControls && !controlsStay && !isCovered && !isReadingAloud && showsArt }

        /// Whether this tip may show now, and what it says would be true.
        public func suits(_ hint: ReaderHint) -> Bool { isCalm && (hint != .doubleTap || comesCloser) }
    }
}
