import Foundation

/// Language tags name one edition in many ways. Region variants share an edition; writing systems that differ stay
/// apart, as in the web reader.
public enum EditionTag {
    /// Two tags with the same key are the same edition.
    public static func key(_ tag: String) -> String {
        let parts = tag.lowercased().split(separator: "-")
        let base = parts.first ?? ""
        if base == "zh" || base == "cmn" {
            return parts.contains(where: { ["hant", "tw", "hk", "mo"].contains($0) }) ? "zh-hant" : "zh-hans"
        }
        if base == "pa", parts.contains("arab") { return "pa-arab" }
        return String(base)
    }

    /// The edition among `available` that `requested` names.
    public static func match(_ requested: String?, in available: [String]) -> String? {
        guard let requested else { return nil }
        let wanted = key(requested)
        return available.first { key($0) == wanted }
    }
}

/// "Read in Hindi": a comic opens in the language it was made in, and has an edition in the reader's own.
public struct EditionOffer: Equatable, Sendable {
    /// The edition in the person's language.
    public let edition: String
    /// The one the comic opens in otherwise.
    public let original: String

    /// Nil when there is nothing to ask. `preferred` are the device's languages, the first one first: the first of them
    /// that the comic has decides, so somebody who reads the original first is not asked about their second language.
    /// `hasPlace` ends it for good: the comic was opened here before, and the edition menu changes it from then on.
    public init?(preferred: [String], editions: [String], original: String, hasPlace: Bool) {
        guard !hasPlace, let wanted = preferred.lazy.compactMap({ EditionTag.match($0, in: editions) }).first,
              EditionTag.key(wanted) != EditionTag.key(original) else { return nil }
        edition = wanted
        self.original = original
    }
}
