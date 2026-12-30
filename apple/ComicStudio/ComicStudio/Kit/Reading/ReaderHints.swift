import Foundation

/// What the reader points out to somebody new, in this order. The names are stored.
public enum ReaderHint: String, CaseIterable, Sendable {
    /// A tap in the middle of the page hides the controls and brings them back.
    case middleTap
    /// A double tap looks closer at a panel.
    case doubleTap
}

/// What stands on top of the bottom bar, where there is room for one thing. The Undo of a comic just hidden goes first,
/// then the way back after a jump, and a tip can wait for another day.
public enum ReaderNote: Equatable, Sendable {
    case hidden, wayBack, tip

    public init?(isHidden: Bool, hasWayBack: Bool, hasTip: Bool) {
        if isHidden {
            self = .hidden
        } else if hasWayBack {
            self = .wayBack
        } else if hasTip {
            self = .tip
        } else {
            return nil
        }
    }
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
        /// The controls never hide: the person wants them to stay, or uses VoiceOver or Switch Control. A tap in the middle
        /// then does nothing, or something else.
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

/// How the pages of a comic go by. Reader settings show and explain what counts there.
public enum ReadingManner: CaseIterable, Sendable {
    case pages
    /// A vertical comic as one column that scrolls.
    case column
    /// Away from any comic, in Account, where both count.
    case everyComic

    /// `kind` is the comic's own word for it. `turnsOneByOne`: with VoiceOver or Switch Control a vertical comic is turned
    /// like any other, because a column would be one element without an end.
    public init(kind: String?, turnsOneByOne: Bool) {
        self = PageManner(kind: kind).isVertical && !turnsOneByOne ? .column : .pages
    }
}

/// The rows of Reader settings (§ 4.6.7) in their three groups. How to turn and zoom comes after them.
public struct ReaderSettingRows: Equatable, Sendable {
    public enum Row: CaseIterable, Identifiable, Sendable {
        case pageTurn, foldToTurn, background, keepsScreenOn, keepsButtons
        case speed, voice
        case skipsSoundEffects, followsPanels

        public var id: Self { self }
    }

    public let page: [Row]
    public let readToMe: [Row]
    public let whileItReads: [Row] = [.skipsSoundEffects, .followsPanels]
    /// Why there is no choice of a page turn.
    public let noTurns: String?

    /// `hasVoices`: one voice alone is no choice.
    public init(_ manner: ReadingManner, hasHinge: Bool, hasVoices: Bool) {
        let isColumn = manner == .column
        page = (isColumn ? [] : [.pageTurn]) + (hasHinge ? [.foldToTurn] : []) + [.background, .keepsScreenOn, .keepsButtons]
        readToMe = [.speed] + (hasVoices ? [.voice] : [])
        noTurns = isColumn ? "This comic scrolls, so there are no pages to turn." : nil
    }
}

/// One line of How to turn and zoom. The sentences are the same in a book that is read from right to left.
public enum ReaderGesture: CaseIterable, Identifiable, Sendable {
    case turn, middleTap, panel, pinch, pageNumber
    case scroll, sideTap, zoom, clock
    case threeFingers, twoFingers, rotor
    case arrowKeys, scrollKeys, spaceKey, homeAndEndKeys

    public var id: Self { self }

    public var words: String {
        switch self {
        case .turn: return "Swipe, or tap a side of the page, to turn it."
        case .middleTap: return "Tap the middle to show or hide the buttons."
        case .panel: return "Double-tap a panel to fill the screen with it."
        case .pinch: return "Pinch to zoom."
        case .pageNumber: return "Drag along the page number to go through the book."
        case .scroll: return "Scroll to read on."
        case .sideTap: return "Tap a side to go on by most of a screen."
        case .zoom: return "Double-tap or pinch to zoom."
        case .clock: return "Tap the clock to go back to the start."
        case .threeFingers: return "Swipe left or right with three fingers to turn the page."
        case .twoFingers: return "Double-tap with two fingers to pause Read to me, and again to go on."
        case .rotor: return "Set the rotor to Actions for Read to me, the transcript and each panel."
        case .arrowKeys: return "Press the left or right arrow key to go from page to page."
        case .scrollKeys: return "Press the up or down arrow key to scroll a little."
        case .spaceKey: return "Press Space to go on, or Shift and Space to go back."
        case .homeAndEndKeys: return "Press Home or End for the first page or the last."
        }
    }
}

/// How to turn and zoom (§ 5.2): what the fingers do here, or what they do with VoiceOver, and the keys where there are
/// some.
public struct ReaderGestureGroup: Equatable, Identifiable, Sendable {
    public let title: String?
    public let gestures: [ReaderGesture]

    public var id: String { title ?? "" }

    /// `buttonsStay`: a tap in the middle does nothing then.
    public static func all(_ manner: ReadingManner, usesVoiceOver: Bool, buttonsStay: Bool,
                           hasKeyboard: Bool) -> [ReaderGestureGroup] {
        let middle: [ReaderGesture] = buttonsStay ? [] : [.middleTap]
        let pages = [.turn] + middle + [.panel, .pinch, .pageNumber]
        let column = [.scroll, .sideTap] + middle + [.zoom, .clock]
        var groups: [ReaderGestureGroup]
        if usesVoiceOver {
            groups = [ReaderGestureGroup(title: nil, gestures: [.threeFingers, .twoFingers, .rotor])]
        } else {
            switch manner {
            case .pages: groups = [ReaderGestureGroup(title: nil, gestures: pages)]
            case .column: groups = [ReaderGestureGroup(title: nil, gestures: column)]
            case .everyComic:
                groups = [ReaderGestureGroup(title: "Comics with pages", gestures: pages),
                          ReaderGestureGroup(title: "Comics that scroll", gestures: column)]
            }
        }
        if hasKeyboard {
            let up: [ReaderGesture] = manner == .column ? [.scrollKeys] : []
            groups.append(ReaderGestureGroup(title: "With a keyboard", gestures: [.arrowKeys] + up + [.spaceKey, .homeAndEndKeys]))
        }
        return groups
    }
}
