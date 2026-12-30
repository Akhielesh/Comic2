import Foundation
import Observation

/// What the reader knows of the person's own comics while the app runs. Nothing of it is written to this device, and it
/// goes with the account.
@MainActor
@Observable
final class OwnReaderMemory {
    static let shared = OwnReaderMemory()

    struct Place: Equatable {
        /// 0 is the cover.
        let page: Int
        let language: String
    }

    /// The comic that was deleted last: a reader that has it open closes.
    private(set) var deleted: UUID?

    @ObservationIgnored private var places: [UUID: Place] = [:]
    /// The comics only the web's reader can show.
    @ObservationIgnored private var webOnly: Set<UUID> = []
    /// The server does not have the way to read one yet.
    @ObservationIgnored private var isServerOlder = false

    private init() {}

    /// Asking first would only lead to the Studio as well.
    func opensInStudio(_ comic: UUID) -> Bool { isServerOlder || webOnly.contains(comic) }

    func note(_ outcome: OwnComicOutcome, of comic: UUID) {
        switch outcome {
        case .webOnly:
            webOnly.insert(comic)
        case .olderServer:
            isServerOlder = true
        case .readable:
            // It has changed since, or the Studio asked, which asks each time.
            webOnly.remove(comic)
            isServerOlder = false
        default:
            break
        }
    }

    func place(in comic: UUID) -> Place? { places[comic] }

    /// Nil once it was read to its end: it opens at its start again.
    func keep(_ place: Place?, in comic: UUID) { places[comic] = place }

    func wasDeleted(_ comic: UUID) {
        places[comic] = nil
        deleted = comic
    }

    /// Nobody is signed in any more, or somebody else is.
    func forget() {
        places = [:]
        webOnly = []
        isServerOlder = false
        if deleted != nil { deleted = nil }
    }
}
