import Foundation

/// The narrator's voice the person chose for each language, kept on this device as JSON text. A language that is not in
/// it leaves the choice to the app.
public struct VoiceChoices: Equatable, Sendable {
    private var voices: [String: String]

    /// Text that cannot be read counts as no choice at all.
    public init(stored: String = "") {
        voices = (try? JSONDecoder().decode([String: String].self, from: Data(stored.utf8))) ?? [:]
    }

    /// The same choices always make the same text.
    public var stored: String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        guard !voices.isEmpty, let data = try? encoder.encode(voices) else { return "" }
        return String(decoding: data, as: UTF8.self)
    }

    /// The identifier of the voice for a language in any of its regions; nil is Automatic.
    public subscript(language: String) -> String? {
        get { voices[NarrationCasting.spokenLanguage(language)] }
        set { voices[NarrationCasting.spokenLanguage(language)] = newValue }
    }

    /// What one choice is for: "English", in all its regions.
    public static func name(of language: String) -> String {
        NarrationProblem.name(of: NarrationCasting.spokenLanguage(language))
    }
}

/// Where the device's Settings keep the voices. No link leads there, so the app says it in words.
public enum VoiceSettings {
    /// iOS 26 and macOS 26 gave the page its new name.
    public static func path(system: Int = ProcessInfo.processInfo.operatingSystemVersion.majorVersion) -> String {
        "Settings › Accessibility › \(system >= 26 ? "Read & Speak" : "Spoken Content") › Voices"
    }
}
