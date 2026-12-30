import Foundation

/// Whether the transcript is open, as one window's reader keeps it (§ 2.8): a comic that comes back after the app was
/// ended comes back with it. At the accessibility text sizes the words are part of reading, so there it opens with every
/// comic, until the person closes it.
public struct KeptTranscript: Codable, Equatable, Sendable {
    private var comic: String?
    private var isOpen = false
    private var staysClosedAtLargeText = false

    public init() {}

    public init(stored: String) {
        self = (try? JSONDecoder().decode(Self.self, from: Data(stored.utf8))) ?? Self()
    }

    public var stored: String {
        (try? JSONEncoder().encode(self)).map { String(decoding: $0, as: UTF8.self) } ?? ""
    }

    /// A comic opens; nil for one that leaves nothing behind. Says whether the transcript opens with it.
    public mutating func opens(_ comic: String?, atLargeText isLarge: Bool) -> Bool {
        let comesBack = comic != nil && comic == self.comic
        let opens = comesBack ? isOpen : isLarge && !staysClosedAtLargeText
        self.comic = comic
        isOpen = opens
        return opens
    }

    /// The person opened or closed it with `comic`.
    public mutating func turned(on: Bool, with comic: String?, atLargeText isLarge: Bool) {
        self.comic = comic
        isOpen = on
        if isLarge { staysClosedAtLargeText = !on }
    }

    /// The reader was closed, so the next comic starts afresh.
    public mutating func readerClosed() {
        comic = nil
        isOpen = false
    }
}

/// Whether the transcript the person has open shows just now (§ 4.6.6). It steps aside by itself and comes back by itself,
/// and neither is the person closing it: `KeptTranscript` hears nothing of it.
public struct TranscriptStanding: Equatable, Sendable {
    /// The person opened it and has not closed it.
    public var isOpen: Bool
    public var place: TranscriptPlace
    /// The End card has its place, and nothing moves there any more.
    public var isAtEnd: Bool
    /// What else wants to be over the pages.
    public var givesWay: TranscriptGivesWay

    public init(isOpen: Bool, place: TranscriptPlace, isAtEnd: Bool, givesWay: TranscriptGivesWay) {
        self.isOpen = isOpen
        self.place = place
        self.isAtEnd = isAtEnd
        self.givesWay = givesWay
    }

    /// The End card has the screen to itself. A sheet makes room for another one; beside the page or under it the words
    /// are part of the page, and a sheet covers both.
    public var shows: Bool { isOpen && !isAtEnd && (place != .sheet || givesWay == .no) }

    /// Whether the End card has its place. In a column that is so once it lies still there, or the words would come and go
    /// while a finger moves it. `stood` is what this said last: words that come back beside the pages make them shorter,
    /// and a card that has come up with that, and not by the person's doing, does not send them away again.
    public static func endCardStands(_ stood: Bool, at position: ReaderPosition, rest: ColumnPlan.Rest?) -> Bool {
        guard let rest else { return position.isAtEnd }
        return rest.spot.position.isAtEnd && (stood || position.isAtEnd)
    }
}

/// The transcript's sheet while something else shows over the pages, such as the list of pages or a report. One sheet
/// shows at a time, and what is asked for goes first.
public enum TranscriptGivesWay: Equatable, Sendable {
    case no
    /// Something has been asked for and is still to come. A question may first look something up.
    case asked
    /// It is there.
    case covered

    /// Something covers the pages, or nothing does any more.
    public mutating func hears(isCovered: Bool) {
        if isCovered, self == .asked { self = .covered }
    }

    /// How long nothing covers the pages before the transcript is back. What was there takes a moment to leave, and what
    /// never came is not waited for long.
    public var patience: TimeInterval {
        switch self {
        case .no: return 0
        case .asked: return 2.5
        case .covered: return QuestionRoom.leaving
        }
    }
}
