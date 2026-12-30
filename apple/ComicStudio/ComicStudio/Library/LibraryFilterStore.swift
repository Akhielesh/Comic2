import Observation
import SwiftUI

/// Which comics the Library shows: one choice for every window, kept on this device (`LibraryFilterStanding`).
@MainActor
@Observable
final class LibraryFilterStore {
    static let shared = LibraryFilterStore()

    private var standing: LibraryFilterStanding
    /// Goes up when the person chooses in the Library, whose light tap follows it, and not when Search, a sign-in or a
    /// sign-out changes the filter.
    private(set) var choices = 0
    @ObservationIgnored private let files = LibraryFiles()
    /// The sign-in whose question the server has not answered. Not kept, because a launch never asks.
    @ObservationIgnored private var unanswered: String?

    private init() {
        standing = files.read(.filter, as: LibraryFilterStanding.self) ?? LibraryFilterStanding()
    }

    /// Setting it is the person's own choice.
    var filter: LibraryFilter {
        get { standing.filter }
        set {
            if newValue != filter { choices += 1 }
            change { $0.choose(newValue) }
        }
    }

    /// The person's own choice too, made in Search. The Library is not in sight then, and would tap only once they are
    /// back there.
    func showAll() {
        change { $0.choose(.all) }
    }

    /// Asks once whether this is a young creator's account, whose Library starts with the kids-friendly comics.
    func signedIn(_ person: String) async {
        change { $0.signedIn(person) }
        guard standing.isYoung == nil else { return }
        unanswered = person
        await askAgain()
    }

    /// Back in the app after a sign-in the server did not answer. No answer leaves every comic on the shelves.
    func askAgain() async {
        guard let person = unanswered else { return }
        unanswered = nil
        let session = AccountSession.shared
        do {
            let isYoung = try await session.api.caps().isYoungCreator
            change { $0.learned(isYoung: isYoung, of: person) }
        } catch is AccountKeeper.Ending {
            await session.sessionMayHaveEnded()
        } catch {
            if standing.person == person { unanswered = person }
        }
    }

    func signedOut() {
        unanswered = nil
        change { $0.signedOut() }
    }

    func startedSignedOut() {
        change { $0.startedSignedOut() }
    }

    private func change(_ edit: (inout LibraryFilterStanding) -> Void) {
        var next = standing
        edit(&next)
        guard next != standing else { return }
        standing = next
        files.write(next, as: .filter)
    }
}
