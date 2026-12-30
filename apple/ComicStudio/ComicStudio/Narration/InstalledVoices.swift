import AVFoundation
import Observation

/// The voices on this device, and which of them reads what when nobody has chosen. Listing them waits for another process,
/// a moment as a rule and much longer when that one is busy, so it has a thread of its own: on Swift's shared ones a few
/// waiting looks would hold up everything else the app does. What the last look found is at hand meanwhile. The voices
/// change while the app runs: more can be fetched in Settings, and removed there.
@MainActor
@Observable
final class InstalledVoices {
    static let shared = InstalledVoices()

    /// Nil until the first look.
    private(set) var casting: NarrationCasting?
    /// Goes up when a voice has come or gone since the last look.
    private(set) var changes = 0

    @ObservationIgnored private var observer: (any NSObjectProtocol)?
    @ObservationIgnored private let looking = SharedLook { await InstalledVoices.ask() }

    private nonisolated static let queue = DispatchQueue(label: "ai.dreamstreamstudio.comicstudio.voices",
                                                         qos: .userInitiated)

    private static let looks = VoiceLooks {
        let before = shared.changes
        await shared.look()
        return shared.changes != before
    }

    /// The first look, taken before a page that lists the voices can be opened, so its row does not come in late, under a
    /// finger on its way to another.
    func lookAhead() async {
        guard casting == nil else { return }
        listen()
        keep(await looking.soonest())
    }

    @discardableResult
    func look() async -> NarrationCasting {
        listen()
        let found = await looking.fresh()
        keep(found)
        return found
    }

    private func keep(_ found: NarrationCasting) {
        guard found != casting else { return }
        if casting != nil { changes += 1 }
        casting = found
    }

    private nonisolated static func ask() async -> NarrationCasting {
        await withCheckedContinuation { answer in
            queue.async {
                let languages = [AVSpeechSynthesisVoice.currentLanguageCode()] + Locale.preferredLanguages
                answer.resume(returning: NarrationCasting(voices: installed(), preferredLanguages: languages))
            }
        }
    }

    private func listen() {
        guard observer == nil else { return }
        observer = NotificationCenter.default.addObserver(
            forName: AVSpeechSynthesizer.availableVoicesDidChangeNotification, object: nil, queue: .main
        ) { _ in
            Task { @MainActor in Self.looks.word() }
        }
    }

    /// In a fixed order, so that two looks at the same voices are equal.
    private nonisolated static func installed() -> [NarrationVoice] {
        #if DEBUG && targetEnvironment(simulator)
        if let scripted = scripted() { return scripted }
        #endif
        return AVSpeechSynthesisVoice.speechVoices().map { voice in
            let quality: NarrationVoice.Quality
            switch voice.quality {
            case .premium: quality = .premium
            case .enhanced: quality = .enhanced
            default: quality = .standard
            }
            let traits: AVSpeechSynthesisVoice.Traits = [.isNoveltyVoice, .isPersonalVoice]
            return NarrationVoice(identifier: voice.identifier, name: voice.name, language: voice.language,
                                  quality: quality, isUnsuitable: !voice.voiceTraits.isDisjoint(with: traits))
        }.sorted { $0.identifier < $1.identifier }
    }

    #if DEBUG && targetEnvironment(simulator)
    /// Simulators differ in the voices they have. COMIC_UI_TEST_VOICES names a UI test's own: "Kate|en-GB|enhanced", with
    /// a comma between two and "standard" or "premium" for the others.
    private nonisolated static func scripted() -> [NarrationVoice]? {
        guard let list = ProcessInfo.processInfo.environment["COMIC_UI_TEST_VOICES"] else { return nil }
        let qualities: [String: NarrationVoice.Quality] = ["enhanced": .enhanced, "premium": .premium]
        return list.split(separator: ",").compactMap { voice in
            let parts = voice.split(separator: "|").map(String.init)
            guard parts.count == 3 else { return nil }
            return NarrationVoice(identifier: "uitest." + parts[0], name: parts[0], language: parts[1],
                                  quality: qualities[parts[2]] ?? .standard)
        }
    }
    #endif
}
