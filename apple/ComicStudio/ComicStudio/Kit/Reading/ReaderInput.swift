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
}

public enum ReaderMove: Equatable, Sendable {
    case next, previous, first, last

    /// The arrows point where the page goes, so they swap in a right-to-left book; the other keys follow the story.
    public init(key: ReaderKey, rightToLeft: Bool) {
        switch key {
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
}

/// When the reader's bars show (§ 5.1). Turning by hand on the page hides them. A page Read to me turned leaves them
/// as they are, so its controls neither vanish nor come up over the art. The End card and any key bring them back.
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
        case .swipe, .edgeTap, .fold: isShown = false
        case .keyboard: isShown = true
        case .controls, .narration: break
        }
    }
}

/// The scrubber's track (§ 5.1). It runs in the reading direction: a right-to-left book starts at the right.
public enum PageScrubber {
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

/// The place in the book as the bars say it: by the page's own number, as the page itself does. The cover is not
/// numbered, so a count of positions would say another number than the page.
public enum PageCount {
    public static func text(number: Int, lastNumber: Int, isAtEnd: Bool) -> String {
        if isAtEnd { return "The End" }
        return number == 0 ? "Cover" : "\(number) of \(max(number, lastNumber))"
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
