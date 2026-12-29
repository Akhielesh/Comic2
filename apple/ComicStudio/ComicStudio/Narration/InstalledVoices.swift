import AVFoundation
import Observation

/// The voices on this device, and which of them reads what when nobody has chosen. Listing them asks another process and
/// can take a moment, so it happens off the main thread, and what the last look found is at hand meanwhile. They change
/// while the app runs: more can be fetched in Settings, and removed there.
@MainActor
@Observable
final class InstalledVoices {
    static let shared = InstalledVoices()

    /// Nil until the first look.
    private(set) var casting: NarrationCasting?
    /// Goes up when a voice has come or gone since the last look.
    private(set) var changes = 0

    @ObservationIgnored private var observer: (any NSObjectProtocol)?
    @ObservationIgnored private var waiting: Task<Void, Never>?
    @ObservationIgnored private var lookedAt = Date.distantPast

    @discardableResult
    func look() async -> NarrationCasting {
        listen()
        let found = await Task.detached(priority: .userInitiated) {
            NarrationCasting(voices: Self.installed(),
                             preferredLanguages: [AVSpeechSynthesisVoice.currentLanguageCode()] + Locale.preferredLanguages)
        }.value
        lookedAt = Date()
        if found != casting {
            if casting != nil { changes += 1 }
            casting = found
        }
        return found
    }

    private func listen() {
        guard observer == nil else { return }
        observer = NotificationCenter.default.addObserver(
            forName: AVSpeechSynthesizer.availableVoicesDidChangeNotification, object: nil, queue: .main
        ) { _ in
            Task { @MainActor in InstalledVoices.shared.lookSoon() }
        }
    }

    /// The system can say so several times in a row. Word that comes on the heels of a look is about what it has seen.
    private func lookSoon() {
        guard waiting == nil, Date().timeIntervalSince(lookedAt) > 1 else { return }
        waiting = Task {
            try? await Task.sleep(for: .seconds(1))
            await look()
            waiting = nil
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
