import SwiftUI

private struct StartComicLikeKey: EnvironmentKey {
    static var defaultValue: ((String) -> Void)? { nil }
}

extension EnvironmentValues {
    /// Starts a new comic with the look of a Studio Original, by its slug, after signing in when nobody is. Set by the
    /// shell; without it nothing offers "Start a comic like this".
    var startComicLike: ((String) -> Void)? {
        get { self[StartComicLikeKey.self] }
        set { self[StartComicLikeKey.self] = newValue }
    }
}
