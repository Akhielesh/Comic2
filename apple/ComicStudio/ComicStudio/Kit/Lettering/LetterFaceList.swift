import Foundation

/// Which typeface draws which character of a page's letters, as a browser decides it for the same text. Read from
/// Lettering/LetterFaces.json: the typefaces the app brings along, each in a few files with some of the characters.
public struct LetterFaceList: Decodable, Sendable {
    /// One file of a typeface, at one weight and slant, and where it lies in Lettering/LetterFaces.zip.
    public struct Face: Decodable, Hashable, Sendable {
        public let family: String
        public let weight: Int
        public let italic: Bool
        public let slice: String
        public let file: String
        /// Its first byte in the archive, how many there are, and how many they become.
        public let at, size, full: Int
    }

    /// Neighbouring characters drawn by one file, or by a typeface of the device where `face` is nil.
    public struct Run: Equatable, Sendable {
        public var text: String
        public let face: Face?
    }

    public let faces: [Face]
    private let slices: [String: [ClosedRange<UInt32>]]
    private let fallbacks: [String: [String]]
    private let byFamily: [String: [Face]]

    public init(from decoder: Decoder) throws {
        enum Key: String, CodingKey { case slices, fallbacks, faces }
        let fields = try decoder.container(keyedBy: Key.self)
        faces = try fields.decode([Face].self, forKey: .faces)
        fallbacks = try fields.decode([String: [String]].self, forKey: .fallbacks)
        slices = try fields.decode([String: [[UInt32]]].self, forKey: .slices).mapValues { ranges in
            try ranges.map { range in
                guard range.count == 2, range[0] <= range[1] else {
                    throw DecodingError.dataCorruptedError(forKey: .slices, in: fields, debugDescription: "range")
                }
                return range[0]...range[1]
            }
        }
        byFamily = Dictionary(grouping: faces, by: \.family)
    }

    /// The names to look for on the device, in order, for what no file of this family draws. After them it is the
    /// device's own typeface.
    public func deviceNames(for family: String) -> [String] {
        fallbacks[family] ?? [family]
    }

    /// The text in pieces, each for one file. A letter stays with its accents.
    public func runs(of text: String, family: String, weight: Int, italic: Bool) -> [Run] {
        guard let family = byFamily[family] else { return text.isEmpty ? [] : [Run(text: text, face: nil)] }
        var nearest: [String: Face] = [:]
        // Where two slices have the same character, the one listed last draws it.
        let order = family.map(\.slice).reversed().reduce(into: [String]()) { if !$0.contains($1) { $0.append($1) } }
        for slice in order {
            let files = family.filter { $0.slice == slice }
            let slanted = files.filter { $0.italic == italic }
            nearest[slice] = (slanted.isEmpty ? files : slanted).min {
                (abs($0.weight - weight), $0.weight) < (abs($1.weight - weight), $1.weight)
            }
        }
        var runs: [Run] = []
        for character in text {
            let first = character.unicodeScalars.first?.value ?? 0
            let face = order.first { slices[$0]?.contains { $0.contains(first) } == true }.flatMap { nearest[$0] }
            if let last = runs.indices.last, runs[last].face == face {
                runs[last].text.append(character)
            } else {
                runs.append(Run(text: String(character), face: face))
            }
        }
        return runs
    }

    /// Tells the device which of its typefaces writes signs that several languages share, where the family says so.
    public static func language(ofFamily family: String) -> String? {
        ["Noto Sans JP": "ja", "Noto Sans KR": "ko", "Noto Sans SC": "zh-Hans", "Noto Nastaliq Urdu": "ur",
         "Noto Naskh Arabic": "ar", "Noto Sans Devanagari": "hi", "Noto Sans Bengali": "bn"][family]
    }
}

/// Who made the typefaces the app brings along, and the licences they came with (Lettering/LetterCredits.json).
public struct LetterCredits: Decodable, Sendable {
    public struct Typeface: Decodable, Identifiable, Sendable {
        public let name, copyright, licence: String
        public var id: String { name }
    }

    public struct Licence: Decodable, Identifiable, Hashable, Sendable {
        public let id, name: String
        /// One paragraph to a line.
        public let text: String
    }

    public let typefaces: [Typeface]
    public let licences: [Licence]
}
