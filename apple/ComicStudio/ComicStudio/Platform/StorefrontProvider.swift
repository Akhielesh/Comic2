import Foundation
import StoreKit

/// The App Store storefront as an alpha-3 country code ("USA"), or nil when there is none. Storefront-gated features
/// ask here instead of StoreKit directly (D6): CI simulators have no storefront, so a Debug simulator build launched
/// with `COMIC_UI_TEST_STOREFRONT` ("USA", "GBR", or "none") uses that value and ignores StoreKit.
enum StorefrontProvider {
    static func countryCode() async -> String? {
        #if DEBUG && targetEnvironment(simulator)
        if let override = ProcessInfo.processInfo.environment["COMIC_UI_TEST_STOREFRONT"] {
            return StorefrontCode.parse(override)
        }
        #endif
        return StorefrontCode.parse(await Storefront.current?.countryCode)
    }

    /// Later storefront changes (the person switches App Store country while the app runs). With the Debug override
    /// the storefront never changes, so the stream finishes at once.
    static func updates() -> AsyncStream<String?> {
        AsyncStream { continuation in
            #if DEBUG && targetEnvironment(simulator)
            if ProcessInfo.processInfo.environment["COMIC_UI_TEST_STOREFRONT"] != nil {
                continuation.finish()
                return
            }
            #endif
            let task = Task {
                for await storefront in Storefront.updates {
                    continuation.yield(StorefrontCode.parse(storefront.countryCode))
                }
                continuation.finish()
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }
}
