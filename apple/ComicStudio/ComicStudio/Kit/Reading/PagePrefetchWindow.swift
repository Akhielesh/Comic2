import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The connection a page would come over, as far as prefetching cares.
public enum ReadingConnection: Sendable, Equatable {
    case unmetered, cellular, lowData, offline
}

/// The files a page's picture comes in. A page without a smaller copy has its full file in that copy's place.
public enum PageFile: Int, Comparable, CaseIterable, Sendable {
    /// About 480 pixels wide: sharp as a thumbnail, soft as a page.
    case small
    /// About 1080 pixels wide: sharp on a phone until somebody comes closer.
    case medium
    case full

    public static func < (one: Self, other: Self) -> Bool { one.rawValue < other.rawValue }
}

/// Which pages are kept decoded around the one on screen (§ 5.4), nearest need first. The next and the previous leaf
/// are always in it, so a turn either way starts with its page ready; without a metered connection so is the leaf after
/// next. Low Data Mode does not fetch a page nobody has asked for except the next one, and neither does the person's own
/// comic on any metered connection (`keepsOnlyNext`): in its medium file, so that a turn rarely waits for new links.
public struct PagePrefetchWindow: Equatable, Sendable {
    /// Page positions to hold decoded, in the order to prepare them.
    public let decoded: [Int]
    /// The ones of them that may be downloaded; the others are prepared only from data already held.
    public let mayFetch: Set<Int>
    /// The file the pages on screen are asked for in, and the one their neighbours are; a full file on the device always
    /// goes first. Low Data Mode does without the full one, on screen until somebody zooms or asks for a panel. Without a
    /// connection no full file can come, and a page read in Low Data Mode may still have its medium one.
    public let visibleFile: PageFile
    public let neighbourFile: PageFile
    /// Whether the pictures in a page's frames may come before the page is on screen. They have no smaller file, and one
    /// page can have many, so Low Data Mode waits for the page.
    public let fetchesFramesAhead: Bool

    public init(leaves: ReaderLeaves, current: Int, connection: ReadingConnection, movingForward: Bool = true,
                isCloser: Bool = false, keepsOnlyNext: Bool = false) {
        let visible = Array(leaves.pages(at: current))
        let next = Array(leaves.pages(at: current + 1))
        let previous = Array(leaves.pages(at: current - 1))
        var order = visible + (movingForward ? next + previous : previous + next)
        if connection == .unmetered {
            order += leaves.pages(at: current + (movingForward ? 2 : -2))
        }
        let onlyNext = connection == .lowData || (keepsOnlyNext && connection == .cellular)
        self.init(decoded: order, mayFetch: onlyNext ? Set(visible + (movingForward ? next : previous)) : Set(order),
                  connection: connection, isCloser: isCloser, keepsOnlyNext: keepsOnlyNext)
    }

    /// In a column (`ColumnPlan`) the pages `inSight`, two ahead of them and one behind, on every connection: nobody stops
    /// at a page's end there, and in Low Data Mode the ones around come in their small file.
    public init(inSight: Range<Int>, count: Int, connection: ReadingConnection, movingForward: Bool = true,
                isCloser: Bool = false, keepsOnlyNext: Bool = false) {
        let all = 0..<max(0, count)
        let seen = inSight.clamped(to: all)
        let after = Array((seen.upperBound..<seen.upperBound + 2).clamped(to: all))
        let before = Array((seen.lowerBound - 2..<seen.lowerBound).clamped(to: all).reversed())
        let ahead = movingForward ? after : before
        let behind = (movingForward ? before : after).prefix(1)
        let next = ahead.prefix(1)
        let onlyNext = keepsOnlyNext && (connection == .lowData || connection == .cellular)
        self.init(decoded: Array(seen) + next + behind + ahead.dropFirst(),
                  mayFetch: Set(seen).union(next).union(onlyNext ? [] : ahead + behind),
                  connection: connection, isCloser: isCloser, keepsOnlyNext: keepsOnlyNext)
    }

    private init(decoded: [Int], mayFetch: Set<Int>, connection: ReadingConnection, isCloser: Bool, keepsOnlyNext: Bool) {
        self.decoded = decoded
        self.mayFetch = mayFetch
        fetchesFramesAhead = connection != .lowData
        switch connection {
        case .unmetered: (visibleFile, neighbourFile) = (.full, .full)
        case .cellular: (visibleFile, neighbourFile) = (.full, keepsOnlyNext ? .medium : .full)
        case .lowData: (visibleFile, neighbourFile) = (isCloser ? .full : .medium, keepsOnlyNext ? .medium : .small)
        case .offline: (visibleFile, neighbourFile) = (.medium, .medium)
        }
    }
}

/// Why a page's artwork is not there, in the terms the page can act on.
public enum PageLoadProblem: Equatable, Sendable {
    /// The device itself has no connection; the page loads by itself once it is back. A connection that dropped, or a
    /// server that was not found, is `failed`: nothing would announce that it is worth trying again.
    case offline
    case failed

    public init(_ error: Error) {
        guard let network = error as? URLError else {
            self = .failed
            return
        }
        switch network.code {
        case .notConnectedToInternet, .dataNotAllowed, .internationalRoamingOff:
            self = .offline
        default:
            self = .failed
        }
    }

    /// What a page says once its file did not come; nil where nothing is wrong. A page of the person's own comic that was
    /// only being made ready goes without new links, and it asks for them when they turn to it.
    public init?(_ error: Error, isOnScreen: Bool) {
        guard !Self.isCancellation(error), isOnScreen || !(error is OwnComicFiles.NoLink) else { return nil }
        self.init(error)
    }

    public static func isCancellation(_ error: Error) -> Bool {
        error is CancellationError || (error as? URLError)?.code == .cancelled
    }
}
