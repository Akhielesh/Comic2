import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Why a read of the public catalog has nothing new to show.
public enum LibraryTrouble: Error, Sendable, Equatable {
    /// This device has no connection.
    case offline
    /// The catalog did not answer.
    case unavailable

    public init(_ error: Error) {
        if let trouble = error as? LibraryTrouble {
            self = trouble
            return
        }
        switch (error as? URLError)?.code {
        case .notConnectedToInternet?, .dataNotAllowed?, .internationalRoamingOff?: self = .offline
        default: self = .unavailable
        }
    }
}
