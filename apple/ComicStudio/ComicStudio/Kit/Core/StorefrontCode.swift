import Foundation

/// App Store storefront codes (ISO 3166-1 alpha-3, as StoreKit gives them). Storefront-gated behaviour, such as Buy on
/// the web and the studio's billing links, holds only in the United States storefront (R12, R90, R91).
public enum StorefrontCode {
    public static let unitedStates = "USA"

    /// A code from StoreKit or from a Debug override: three letters, upper-cased; nil for anything else, including
    /// "none" and an empty value (no storefront, as on a CI simulator).
    public static func parse(_ raw: String?) -> String? {
        guard let value = raw?.trimmingCharacters(in: .whitespacesAndNewlines).uppercased(), value.count == 3,
              value.unicodeScalars.allSatisfy({ ("A"..."Z").contains($0) }) else { return nil }
        return value
    }

    /// True only for a known United States storefront; an unknown storefront is not the United States.
    public static func isUnitedStates(_ code: String?) -> Bool {
        parse(code) == unitedStates
    }
}
