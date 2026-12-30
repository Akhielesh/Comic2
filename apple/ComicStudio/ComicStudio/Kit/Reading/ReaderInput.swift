import Foundation

/// Where a tap landed (§ 5.2): the outer quarters turn, the middle shows or hides the chrome.
public enum ReaderTapZone: Equatable, Sendable {
    case previous, middle, next

    static let edgeShare = 0.25

    public init(x: Double, width: Double, rightToLeft: Bool) {
        guard width > 0 else {
            self = .middle
            return
        }
        let share = x / width
        if share < Self.edgeShare {
            self = rightToLeft ? .next : .previous
        } else if share > 1 - Self.edgeShare {
            self = rightToLeft ? .previous : .next
        } else {
            self = .middle
        }
    }
}

public enum ReaderKey: CaseIterable, Sendable {
    case leftArrow, rightArrow, space, shiftSpace, pageUp, pageDown, home, end

    /// While a panel is close these go to the next one. The others say in their names where they lead.
    public var stepsPanels: Bool {
        switch self {
        case .leftArrow, .rightArrow, .space, .shiftSpace: return true
        case .pageUp, .pageDown, .home, .end: return false
        }
    }
}

public enum ReaderMove: Equatable, Sendable {
    case next, previous, first, last
    /// Along the column of a vertical comic, wherever its pages begin.
    case scroll(ColumnStep)

    /// The arrows point where the page goes, so they swap in a right-to-left book; the other keys follow the story. In a
    /// column (`scrolls`) Space and the Page keys go on by a screen, as they do in any long text.
    public init(key: ReaderKey, rightToLeft: Bool, scrolls: Bool = false) {
        switch key {
        case .space where scrolls, .pageDown where scrolls: self = .scroll(.screen)
        case .shiftSpace where scrolls, .pageUp where scrolls: self = .scroll(.screenBack)
        case .leftArrow: self = rightToLeft ? .next : .previous
        case .rightArrow: self = rightToLeft ? .previous : .next
        case .space, .pageDown: self = .next
        case .shiftSpace, .pageUp: self = .previous
        case .home: self = .first
        case .end: self = .last
        }
    }
}

/// What turned the page.
public enum ReaderTurnSource: CaseIterable, Sendable {
    case swipe, edgeTap, fold, controls, keyboard, narration
    /// A column scrolled by hand has another page at the reading line.
    case scroll
    /// A tap on the clock, which takes a column to its first page.
    case clock
    /// Back to where a jump began.
    case wayBack
    /// VoiceOver's Pages rotor, which goes to the page itself.
    case rotor
    /// A panel has come closer on the other page of an open spread.
    case panel

    /// Whether the person has turned a page, which ends a look inside and starts a finished comic again.
    public var turnsPage: Bool { self != .panel }

    /// Whether it can lead past more than the next page, so that a way back is worth offering (`WayBack`).
    public var canJump: Bool {
        switch self {
        case .controls, .keyboard, .clock: return true
        case .swipe, .edgeTap, .fold, .narration, .scroll, .wayBack, .rotor, .panel: return false
        }
    }

    /// Whether the reader says the new page's name to VoiceOver. Read to me says a page itself when its voice is quiet,
    /// and the rotor reads the page it lands on.
    public func saysPage(isAtEnd: Bool) -> Bool {
        switch self {
        case .narration: return isAtEnd
        case .rotor, .panel: return false
        case .swipe, .edgeTap, .fold, .controls, .keyboard, .scroll, .clock, .wayBack: return true
        }
    }
}

/// When the reader's bars show (§ 5.1). Turning by hand on the page hides them. A page Read to me turned leaves them
/// as they are, so its controls neither vanish nor come up over the art. The End card and any key bring them back, and
/// so does a tap on the clock: the way back stands on them.
/// Read to me puts them away as it begins, so only its player stays over the page, and brings them back when it ends.
public struct ReaderChromeState: Equatable, Sendable {
    public private(set) var isShown = true

    public init() {}

    public mutating func toggle() {
        isShown.toggle()
    }

    public mutating func show() {
        isShown = true
    }

    public mutating func turned(by source: ReaderTurnSource, isAtEnd: Bool) {
        if isAtEnd {
            isShown = true
            return
        }
        switch source {
        case .swipe, .edgeTap, .fold, .scroll: isShown = false
        case .keyboard, .clock: isShown = true
        case .controls, .narration, .rotor, .panel, .wayBack: break
        }
    }

    /// Read to me has come on or gone. A reading that comes back paused after a launch leaves the bars up: nobody asked
    /// for it a moment ago.
    public mutating func reading(isOn: Bool, isPlaying: Bool) {
        if !isOn {
            isShown = true
        } else if isPlaying {
            isShown = false
        }
    }
}

/// The scrubber's track (§ 5.1). It runs in the reading direction: a right-to-left book starts at the right.
public enum PageScrubber {
    /// The page control opens every page when it is tapped, so a finger scrubs only once it has gone this far sideways.
    public static let reach = 8.0
    /// In a row this wide the track lies open beside the page's number, and every touch on it scrubs.
    public static let openFrom = 700.0

    public static func begins(x: Double, y: Double) -> Bool {
        abs(x) >= reach && abs(x) > abs(y)
    }

    public static func position(x: Double, width: Double, count: Int, rightToLeft: Bool) -> Int {
        guard count > 1, width > 0 else { return 0 }
        let share = min(1, max(0, x / width))
        return Int(((rightToLeft ? 1 - share : share) * Double(count - 1)).rounded())
    }

    /// Where `position` sits on the track, from 0 at the left to 1 at the right.
    public static func share(of position: Int, count: Int, rightToLeft: Bool) -> Double {
        guard count > 1 else { return rightToLeft ? 1 : 0 }
        let share = Double(min(count - 1, max(0, position))) / Double(count - 1)
        return rightToLeft ? 1 - share : share
    }
}

/// How long the book is, as the bars say it after "Page 3": by the pages' own numbers, as the page itself does. The
/// cover is not numbered, so a count of positions would say another number than the page. The cover and The End have
/// their names only.
public enum PageCount {
    public static func text(number: Int, lastNumber: Int, isAtEnd: Bool) -> String? {
        isAtEnd || number == 0 ? nil : "of \(max(number, lastNumber))"
    }
}

/// Where the words of the page go (§ 5.6): beside the page where there is room, over it in a sheet on iPhone, and
/// under it at accessibility text sizes, when they are part of reading. A phone on its side has no height to give, so
/// there they go beside the page.
public enum TranscriptPlace: Equatable, Sendable {
    case beside, sheet, below

    public init(isCompactWidth: Bool, isCompactHeight: Bool, isAccessibilitySize: Bool) {
        if !isCompactWidth {
            self = .beside
        } else if isAccessibilitySize {
            self = isCompactHeight ? .beside : .below
        } else {
            self = .sheet
        }
    }
}
