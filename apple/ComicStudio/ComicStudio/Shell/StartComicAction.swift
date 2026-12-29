import SwiftUI

private struct StartComicLikeKey: EnvironmentKey {
    static var defaultValue: ((String) -> Void)? { nil }
}

extension EnvironmentValues {
    /// Starts a new comic in the look of the Studio Original with this slug, after signing in when that is needed. Set
    /// by the shell; nil where nothing offers it.
    var startComicLike: ((String) -> Void)? {
        get { self[StartComicLikeKey.self] }
        set { self[StartComicLikeKey.self] = newValue }
    }
}
