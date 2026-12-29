import Foundation

/// The Studio's request to be signed in (bridge `auth.handoff`): the nonce the page made and the path it wants.
public struct StudioHandoffRequest: Sendable, Equatable {
    public let nonce: String
    public let path: String

    public init(nonce: String, path: String) {
        self.nonce = nonce
        self.path = path
    }
}

/// The account's answer to a `StudioHandoffRequest`.
public enum StudioHandoffAnswer: Sendable, Equatable {
    /// A single-use sign-in address on the comics origin. Never logged or kept.
    case url(URL)
    /// Nobody is signed in to the app.
    case signedOut
    /// The server could not make an address; the Studio shows its own sign-in.
    case unavailable
}

/// Signs the embedded Studio in as the person signed in to the app.
public protocol StudioHandoffProviding: Sendable {
    func studioHandoff(_ request: StudioHandoffRequest) async -> StudioHandoffAnswer
}

/// How the Studio's web view reaches the account without knowing it: the account sets both at launch.
@MainActor
public enum StudioAccountSeam {
    /// nil until the account code is there: the bridge then offers no hand-off and the Studio uses its own sign-in.
    public static var handoff: (any StudioHandoffProviding)?
    /// Presents the native sign-in over the Studio (bridge `auth.required`); true once somebody is signed in.
    public static var signIn: (() async -> Bool)?
}
