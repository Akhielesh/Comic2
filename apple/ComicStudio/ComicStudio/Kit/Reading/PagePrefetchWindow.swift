import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The connection a page would come over, as far as prefetching cares.
public enum ReadingConnection: Sendable, Equatable {
    case unmetered, cellular, lowData, offline
}

/// Which pages are kept decoded around the one on screen (§ 5.4), nearest need first. The next and the previous leaf
/// are always in it, so a turn either way starts with its page ready; without a metered connection so is the leaf after
/// next. Low Data Mode does not fetch a page nobody has asked for except the next one.
public struct PagePrefetchWindow: Equatable, Sendable {
    /// Page positions to hold decoded, in the order to prepare them.
    public let decoded: [Int]
    /// The ones of them that may be downloaded; the others are prepared only from data already held.
    public let mayFetch: Set<Int>

    public init(leaves: ReaderLeaves, current: Int, connection: ReadingConnection, movingForward: Bool = true) {
        let visible = Array(leaves.pages(at: current))
        let next = Array(leaves.pages(at: current + 1))
        let previous = Array(leaves.pages(at: current - 1))
        var order = visible + (movingForward ? next + previous : previous + next)
        if connection == .unmetered {
            order += leaves.pages(at: current + (movingForward ? 2 : -2))
        }
        decoded = order
        mayFetch = connection == .lowData ? Set(visible + (movingForward ? next : previous)) : Set(order)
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

    public static func isCancellation(_ error: Error) -> Bool {
        error is CancellationError || (error as? URLError)?.code == .cancelled
    }
}
