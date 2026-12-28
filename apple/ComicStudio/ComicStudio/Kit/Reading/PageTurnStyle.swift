import Foundation

/// How the reader turns a page (EXPERIENCE § 5.3), in the order every picker lists them.
public enum PageTurnStyle: String, CaseIterable, Codable, Sendable {
    case flip, paper, slide, fade

    public static let standard = PageTurnStyle.flip

    public var title: String {
        switch self {
        case .flip: return "Flip"
        case .paper: return "Paper"
        case .slide: return "Slide"
        case .fade: return "Fade"
        }
    }

    /// The style a comic's creator chose. A published comic stores `paper` without `turnChosen` when nobody chose, and
    /// the web reads that as Flip (`creatorTurnOf`).
    public static func creatorChoice(turn: String?, chosen: Bool) -> PageTurnStyle {
        guard let turn, let style = PageTurnStyle(rawValue: turn), style != .paper || chosen else { return standard }
        return style
    }

    /// The reader's own pick on this device wins, then the creator's, then Flip.
    public static func resolved(readerPick: PageTurnStyle?, creator: PageTurnStyle?) -> PageTurnStyle {
        readerPick ?? creator ?? standard
    }
}

/// How a turn is drawn right now: the style, after the system's motion and power settings have had their say.
public enum PageTurnRendering: Equatable, Sendable {
    case flip, paper, slide, fade
    /// The new page takes the old one's place at once.
    case instant

    /// Reduce Motion changes the page at once in every style. Low Power Mode turns Paper and Fade into Slide.
    public init(style: PageTurnStyle, reduceMotion: Bool, lowPower: Bool) {
        if reduceMotion {
            self = .instant
            return
        }
        switch style {
        case .flip: self = .flip
        case .paper: self = lowPower ? .slide : .paper
        case .slide: self = .slide
        case .fade: self = lowPower ? .slide : .fade
        }
    }

    /// A whole turn from a tap or a button. Paper is the system's own curl, which sets its own time.
    public var duration: TimeInterval {
        switch self {
        case .flip: return 0.45
        case .slide: return 0.34
        case .fade: return 0.28
        case .paper, .instant: return 0
        }
    }
}
