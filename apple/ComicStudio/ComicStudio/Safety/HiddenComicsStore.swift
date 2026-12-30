import Foundation
import Observation

/// The comics hidden on this device, for signed-in and signed-out people alike. Every window reads the same list, so a
/// comic hidden in one leaves the others at once. Whoever asks what to leave out gets the comics of the creators the
/// person has blocked as well.
@MainActor
@Observable
final class HiddenComicsStore {
    static let shared = HiddenComicsStore()

    /// Only what was hidden here by hand.
    private(set) var list: HiddenComics
    var ids: Set<String> { list.ids(with: BlockedCreatorsStore.shared.blocking) }

    /// Nil in a UI test, which starts with nothing hidden and leaves nothing behind.
    @ObservationIgnored private let defaults: UserDefaults?
    private static let key = "ComicStudio.hiddenComics"

    private init() {
        var defaults: UserDefaults? = .standard
        #if DEBUG && targetEnvironment(simulator)
        if DebugLaunchRoute.isUITestLaunch { defaults = nil }
        #endif
        self.defaults = defaults
        list = HiddenComics(kept: defaults?.data(forKey: Self.key))
    }

    func isHidden(_ id: String) -> Bool {
        ids.contains(id)
    }

    func hide(_ comic: HiddenComics.Entry) {
        list.hide(comic)
        HeldComics.shared.forget(comic.id)
        defaults?.set(list.kept, forKey: Self.key)
    }

    func show(_ id: String) {
        list.show(id)
        defaults?.set(list.kept, forKey: Self.key)
    }
}
