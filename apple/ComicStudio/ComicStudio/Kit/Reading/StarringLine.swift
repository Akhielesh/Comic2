import Foundation

/// The cast on the End card: "Starring Mira, Tara and Bo" (§ 5.7). The names are the comic's own and the words between
/// them the app's, so each part is told apart for the voice that reads it.
public struct StarringLine: Equatable, Sendable {
    public enum Part: Equatable, Sendable {
        case words(String)
        case name(String)
    }

    public let parts: [Part]

    /// Nil when nobody is named.
    public init?(_ names: [String]) {
        guard let last = names.last else { return nil }
        var parts = [Part.words("Starring ")]
        for (index, name) in names.dropLast().enumerated() {
            if index > 0 { parts.append(.words(", ")) }
            parts.append(.name(Self.apart(name)))
        }
        if names.count > 1 { parts.append(.words(" and ")) }
        self.parts = parts + [.name(Self.apart(last))]
    }

    /// Two names written from right to left would run together over the comma between them and change places, so each
    /// stands in an isolate of its own.
    private static func apart(_ name: String) -> String {
        name.unicodeScalars.contains { (0x0590...0x08FF).contains($0.value) } ? "\u{2068}\(name)\u{2069}" : name
    }

    public var text: String {
        parts.map { part in
            switch part {
            case .words(let words), .name(let words): return words
            }
        }.joined()
    }
}
