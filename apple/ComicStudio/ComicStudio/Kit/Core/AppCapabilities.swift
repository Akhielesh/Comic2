import Foundation

/// What this build can do, from its compile conditions (D4, D5). `AppleSDK.xcconfig` sets them:
/// - `COMIC_STUDIO_SIGNED` only when the gitignored `Signing.xcconfig` gives a team and the entitlements file;
/// - `COMIC_STUDIO_PROTOTYPE` only in Debug (create, import, edit and export on the device, R1);
/// - `COMIC_STUDIO_PERSONAL` only by `Install-on-iPhone.command`, for a copy that never goes to the App Store.
/// A signing-only feature shows only when the build is signed and its server side is ready, checked together through
/// `isAvailable(_:serverReady:)`, so an unsigned build never offers something the system would refuse.
public struct AppCapabilities: Sendable, Equatable {
    public enum SignedFeature: String, Sendable, CaseIterable {
        /// Sign in with Apple (also needs `/api/auth/apple/status` `native: true`).
        case signInWithApple
        /// Universal links for `comics.dreamstreamstudio.ai` (also needs the association file served).
        case universalLinks
        /// Password AutoFill for the DreamStream domains (`webcredentials:`).
        case sharedWebCredentials
        /// Remote notifications (also needs the register route).
        case pushNotifications
        /// The App Group the notification extension shares with the app.
        case appGroup
    }

    public let isSigned: Bool
    public let hasPrototype: Bool
    /// A copy somebody built from the source for their own phone, with a free Apple Account.
    public let isPersonal: Bool

    public init(isSigned: Bool, hasPrototype: Bool, isPersonal: Bool = false) {
        self.isSigned = isSigned
        self.hasPrototype = hasPrototype
        self.isPersonal = isPersonal
    }

    /// This build. Swift packages define neither condition, so Kit tests see an unsigned build without the prototype.
    public static let current: AppCapabilities = {
        #if COMIC_STUDIO_SIGNED
        let signed = true
        #else
        let signed = false
        #endif
        #if COMIC_STUDIO_PROTOTYPE
        let prototype = true
        #else
        let prototype = false
        #endif
        #if COMIC_STUDIO_PERSONAL
        let personal = true
        #else
        let personal = false
        #endif
        return AppCapabilities(isSigned: signed, hasPrototype: prototype, isPersonal: personal)
    }()

    /// A signing-only feature is offered only when the build is signed and its server side says it is ready.
    public func isAvailable(_ feature: SignedFeature, serverReady: Bool) -> Bool {
        isSigned && serverReady
    }

    /// Creating, importing, editing and exporting comics on the device (Debug only). Opening drafts and PDFs that are
    /// already on the device stays in every build.
    public var canCreateOnDevice: Bool { hasPrototype }
}
