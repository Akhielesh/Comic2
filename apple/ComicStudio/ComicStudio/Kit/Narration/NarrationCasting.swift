import Foundation

/// A voice installed on the device, as far as choosing one needs to know it.
public struct NarrationVoice: Equatable, Sendable {
    public enum Quality: Int, Comparable, Sendable {
        case standard, enhanced, premium

        public static func < (left: Quality, right: Quality) -> Bool { left.rawValue < right.rawValue }
    }

    public let identifier: String
    public let name: String
    /// BCP 47, such as "en-GB".
    public let language: String
    public let quality: Quality
    /// A joke voice, or a person's own recorded voice: neither reads a comic.
    public let isUnsuitable: Bool

    public init(identifier: String, name: String, language: String, quality: Quality, isUnsuitable: Bool = false) {
        self.identifier = identifier
        self.name = name
        self.language = language
        self.quality = quality
        self.isUnsuitable = isUnsuitable
    }

    /// The old synthesizers iOS keeps for screen readers. They read only where nothing better speaks the language.
    var isMechanical: Bool {
        identifier.hasPrefix("com.apple.eloquence.") || identifier.hasPrefix("com.apple.speech.synthesis.voice.")
    }

    /// "Ava (Premium)", as the person tells it from the others. The system puts the quality in some names itself, in the
    /// device's language.
    public var title: String {
        let word: String
        switch quality {
        case .standard: return name
        case .enhanced: word = "Enhanced"
        case .premium: word = "Premium"
        }
        var plain = name
        if name.hasSuffix(")"), let bracket = name.range(of: " (", options: .backwards) {
            plain = String(name[..<bracket.lowerBound])
        }
        return "\(plain) (\(word))"
    }
}

/// How one line sounds. The numbers multiply the voice's own (1 = unchanged); the person's speed is not in them.
public struct NarrationSound: Equatable, Sendable {
    public let voice: String
    public let pitch: Double
    public let rate: Double
    public let volume: Double
}

/// Who reads what with the device's voices (the web's rules, components/comicstudio/immersive/narration.ts): the
/// narrator has the voice the person chose, else the best one installed for the language, and every character keeps one
/// steady sound, picked by their id. A character's voice is never of a lower quality than the best: when there is no
/// other as good, that voice speaks them at another pitch.
public struct NarrationCasting: Equatable, Sendable {
    private let voices: [NarrationVoice]
    /// The person's own languages, best first ("en-GB"): they pick the accent when the comic does not name one.
    private let preferred: [String]
    /// The narrators the person chose.
    public var chosen: VoiceChoices

    public init(voices: [NarrationVoice], preferredLanguages: [String] = [], chosen: VoiceChoices = VoiceChoices()) {
        self.voices = voices.filter { !$0.isUnsuitable }
        preferred = preferredLanguages.map(Self.key)
        self.chosen = chosen
    }

    /// The voices a person can choose the narrator from, best first. No two read the same in the list.
    public func choices(for language: String) -> [NarrationVoice] {
        var titles = Set<String>()
        return candidates(ranked(for: language)).filter { titles.insert($0.title).inserted }
    }

    /// The voice the person chose, as the list shows it: one that stands behind another of the same name reads as that one.
    /// Nil is Automatic, also when the voice has been removed or speaks another Chinese.
    public func chosenVoice(for language: String) -> NarrationVoice? {
        let candidates = candidates(ranked(for: language))
        let choice = chosen[language]
        guard let title = candidates.first(where: { $0.identifier == choice })?.title else { return nil }
        return candidates.first { $0.title == title }
    }

    private func candidates(_ speaking: [NarrationVoice]) -> [NarrationVoice] {
        let natural = speaking.filter { !$0.isMechanical }
        return natural.isEmpty ? speaking : natural
    }

    /// Nil when no voice on the device speaks the line's language: it is never read in another one.
    public func sound(for line: NarrationLine) -> NarrationSound? {
        let speaking = ranked(for: line.language)
        guard let best = speaking.first else { return nil }
        let narrator = chosenVoice(for: line.language) ?? best
        var voice = narrator
        var pitch = 1.0, rate = 1.0, volume = 1.0
        if let speaker = line.speaker {
            let seed = speaker + "|" + Self.base(line.language)
            let others = speaking.dropFirst().filter {
                $0.quality >= best.quality && $0.isMechanical == best.isMechanical
            }.sorted { $0.identifier < $1.identifier }
            // Whoever the narrator is, the characters sound as they always do. Only the one whose voice was chosen for the
            // narrator changes: they take the best voice, which that leaves free.
            voice = others.isEmpty ? best : others[Int(Self.unit(seed + "|voice") * Double(others.count))]
            if voice == narrator { voice = best }
            pitch = 0.85 + Self.unit(seed + "|pitch") * 0.35
            rate = 0.94 + Self.unit(seed + "|rate") * 0.12
        }
        switch line.kind {
        case .whisper: (rate, volume, pitch) = (rate * 0.92, 0.55, pitch * 0.95)
        case .shout: rate *= 1.12
        case .thought: (rate, volume) = (rate * 0.96, 0.8)
        case .sfx: rate *= 1.05
        case .title: rate *= 0.95
        case .tagline, .speech, .caption: break
        }
        return NarrationSound(voice: voice.identifier, pitch: min(max(pitch, 0.5), 2), rate: min(max(rate, 0.5), 2), volume: volume)
    }

    /// Best first: the accent the comic names, a natural voice, quality, the person's own accent, the language's most
    /// common one, then a fixed order, so the same device always chooses the same voice.
    func ranked(for language: String) -> [NarrationVoice] {
        let wanted = Self.key(language)
        let base = Self.base(wanted)
        let named = Self.region(wanted)
        let own = preferred.first { Self.base($0) == base }.flatMap(Self.region)
        func rank(_ voice: NarrationVoice) -> [Int] {
            let region = Self.region(voice.language)
            return [named != nil && region == named ? 0 : 1, voice.isMechanical ? 1 : 0, -voice.quality.rawValue,
                    own != nil && region == own ? 0 : 1, region == Self.commonRegion[base] ? 0 : 1]
        }
        return voices.filter { voice in
            guard Self.base(voice.language) == base else { return false }
            // Hong Kong's Chinese voices speak Cantonese, another language to a listener.
            return base != "zh" || (Self.region(voice.language) == "hk") == (named == "hk")
        }.map { (voice: $0, rank: rank($0)) }.sorted { left, right in
            if left.rank != right.rank { return left.rank.lexicographicallyPrecedes(right.rank) }
            return left.voice.identifier < right.voice.identifier
        }.map(\.voice)
    }

    private static let commonRegion = ["en": "us", "es": "es", "pt": "br", "fr": "fr", "de": "de", "nl": "nl", "zh": "cn", "it": "it"]

    /// One name for a language in all its regions and scripts ("en"). Cantonese is a language of its own to a listener.
    static func spokenLanguage(_ language: String) -> String {
        let base = Self.base(language)
        return base == "zh" && region(language) == "hk" ? "yue" : base
    }

    private static func key(_ language: String) -> String {
        language.replacingOccurrences(of: "_", with: "-").lowercased()
    }

    /// The language as Apple's voices name it.
    private static func base(_ language: String) -> String {
        let first = key(language).split(separator: "-").first.map(String.init) ?? ""
        switch first {
        case "cmn", "yue": return "zh"
        case "no", "nn": return "nb"
        case "iw": return "he"
        case "in": return "id"
        case "tl": return "fil"
        default: return first
        }
    }

    /// The region a tag names, or the one its Chinese script stands for.
    private static func region(_ language: String) -> String? {
        let parts = key(language).split(separator: "-").map(String.init)
        if parts.first == "yue" { return "hk" }
        if let region = parts.dropFirst().first(where: { $0.count == 2 || Int($0) != nil }) { return region == "mo" ? "hk" : region }
        if parts.contains("hant") { return "tw" }
        if parts.contains("hans") { return "cn" }
        return nil
    }

    /// A number in 0..<1 from a string (FNV-1a), the same on every device and in every session.
    private static func unit(_ seed: String) -> Double {
        var hash: UInt32 = 0x811c_9dc5
        for byte in seed.utf8 {
            hash = (hash ^ UInt32(byte)) &* 0x0100_0193
        }
        // The last characters of a seed reach only the low bits, which alone would hardly move the number.
        hash ^= hash >> 16
        hash = hash &* 0x85eb_ca6b
        hash ^= hash >> 13
        return Double(hash) / 4_294_967_296
    }
}
