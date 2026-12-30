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
        let names = names.map(Self.plain).filter { !$0.isEmpty }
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
        let isRightToLeft = name.unicodeScalars.contains { letter in
            rightToLeft.contains { $0.contains(letter.value) }
        }
        return isRightToLeft ? "\u{2068}\(name)\u{2069}" : name
    }

    /// Hebrew, Arabic and their neighbours, the ready-made forms of their letters, and the scripts after them.
    private static let rightToLeft: [ClosedRange<UInt32>] = [
        0x0590...0x08FF, 0xFB1D...0xFDFF, 0xFE70...0xFEFE, 0x10800...0x10FFF, 0x1E800...0x1EFFF
    ]

    /// A name that turns the writing round would turn the names after it round too.
    private static func plain(_ name: String) -> String {
        String(String.UnicodeScalarView(name.unicodeScalars.filter { letter in
            !(0x202A...0x202E).contains(letter.value) && !(0x2066...0x2069).contains(letter.value)
        }))
    }

    public var text: String {
        parts.map { part in
            switch part {
            case .words(let words), .name(let words): return words
            }
        }.joined()
    }
}
