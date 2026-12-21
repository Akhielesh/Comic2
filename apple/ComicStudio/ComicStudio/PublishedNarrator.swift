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
    /// The audio session's calls wait for the audio hardware, so they run on this queue, in order, never on the main
    /// thread (Apple advises against activating a session there): on a simulator with no audio device they took
    /// seconds, and the reader stopped answering meanwhile.
    private static let sessionQueue = DispatchQueue(label: "ai.dreamstreamstudio.comicstudio.narrator.session")
    /// Which `play` a session activation answers; a later play or a stop leaves an earlier activation's answer unused.
    private var playID = UUID()

    override init() {
        super.init()
        synthesizer.delegate = self
        NotificationCenter.default.addObserver(self, selector: #selector(audioInterrupted(_:)),
                                               name: AVAudioSession.interruptionNotification, object: audioSession)
    }

    /// Reading starts at once (the button shows Stop reading); the first line plays once the session is active.
    func play(_ pageLines: [PublishedNarrationLine], loadAudio: @escaping @Sendable (URL) async throws -> Data) {
        stop()
        let queued = pageLines.filter { !$0.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }[...]
        guard !queued.isEmpty else { return }
        lines = queued
        self.loadAudio = loadAudio
        isPlaying = true
        let id = UUID()
        playID = id
        Self.sessionQueue.async { [weak self] in
            let session = AVAudioSession.sharedInstance()
            let active: Bool
            do {
                try session.setCategory(.playback, mode: .spokenAudio)
                try session.setActive(true)
                active = true
            } catch {
                active = false
            }
            Task { @MainActor in
                guard let self, self.playID == id, self.isPlaying else { return }
                if active {
                    self.playCurrentLine()
                } else {
                    self.stop()
                    self.playbackError = "Audio is unavailable. Try reading this page again."
                }
            }
        }
    }

    func stop() {
        playID = UUID()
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
            Self.sessionQueue.async {
                try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            }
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
