import AVFoundation
import Combine

/// Reads the selected page one line at a time. A new page owns a new queue.
@MainActor
final class PublishedNarrator: NSObject, ObservableObject, AVAudioPlayerDelegate, AVSpeechSynthesizerDelegate {
    @Published private(set) var isPlaying = false
    @Published var playbackError: String?

    private let synthesizer = AVSpeechSynthesizer()
    private let audioSession = AVAudioSession.sharedInstance()
    private var lines: ArraySlice<PublishedNarrationLine> = []
    private var loadAudio: (@Sendable (URL) async throws -> Data)?
    private var clipTask: Task<Void, Never>?
    private var player: AVAudioPlayer?
    private var utterance: AVSpeechUtterance?

    override init() {
        super.init()
        synthesizer.delegate = self
        NotificationCenter.default.addObserver(self, selector: #selector(audioInterrupted(_:)),
                                               name: AVAudioSession.interruptionNotification, object: audioSession)
    }

    func play(_ pageLines: [PublishedNarrationLine], loadAudio: @escaping @Sendable (URL) async throws -> Data) {
        stop()
        lines = pageLines.filter { !$0.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }[...]
        guard !lines.isEmpty else { return }
        do {
            try audioSession.setCategory(.playback, mode: .spokenAudio)
            try audioSession.setActive(true)
        } catch {
            lines = []
            playbackError = "Audio is unavailable. Try reading this page again."
            return
        }
        self.loadAudio = loadAudio
        isPlaying = true
        playCurrentLine()
    }

    func stop() {
        clipTask?.cancel()
        clipTask = nil
        loadAudio = nil
        player?.stop()
        player = nil
        utterance = nil
        synthesizer.stopSpeaking(at: .immediate)
        lines = []
        playbackError = nil
        if isPlaying {
            isPlaying = false
            try? audioSession.setActive(false, options: .notifyOthersOnDeactivation)
        }
    }

    private func playCurrentLine() {
        guard let line = lines.first else {
            stop()
            return
        }
        guard let url = line.clipURL, let loadAudio else {
            speak(line)
            return
        }
        clipTask = Task { [weak self] in
            do {
                let data = try await loadAudio(url)
                guard !Task.isCancelled, let self else { return }
                let clip = try AVAudioPlayer(data: data)
                clip.delegate = self
                if clip.play() {
                    self.player = clip
                } else {
                    self.speak(line)
                }
            } catch {
                guard !Task.isCancelled else { return }
                self?.speak(line)
            }
        }
    }

    private func speak(_ line: PublishedNarrationLine) {
        guard let voice = AVSpeechSynthesisVoice(language: line.language) else {
            stop()
            let language = Locale.current.localizedString(forIdentifier: line.language) ?? line.language
            playbackError = "A voice for \(language) is unavailable on this device."
            return
        }
        let speech = AVSpeechUtterance(string: line.text)
        speech.voice = voice
        utterance = speech
        synthesizer.speak(speech)
    }

    private func advance() {
        lines = lines.dropFirst()
        playCurrentLine()
    }

    // Callbacks can arrive after the reader stops or restarts on another page.
    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish speech: AVSpeechUtterance) {
        Task { @MainActor [weak self] in
            guard let self, self.utterance === speech else { return }
            self.utterance = nil
            self.advance()
        }
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel speech: AVSpeechUtterance) {
        Task { @MainActor [weak self] in
            guard let self, self.utterance === speech else { return }
            self.stop()
        }
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        clipFinished(player, successfully: flag)
    }

    nonisolated func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
        clipFinished(player, successfully: false)
    }

    private nonisolated func clipFinished(_ clip: AVAudioPlayer, successfully: Bool) {
        Task { @MainActor [weak self] in
            guard let self, self.player === clip, let line = self.lines.first else { return }
            self.player = nil
            if successfully {
                self.advance()
            } else {
                self.speak(line)
            }
        }
    }

    @objc private nonisolated func audioInterrupted(_ notice: Notification) {
        guard let raw = notice.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              AVAudioSession.InterruptionType(rawValue: raw) == .began else { return }
        Task { @MainActor [weak self] in self?.stop() }
    }
}
