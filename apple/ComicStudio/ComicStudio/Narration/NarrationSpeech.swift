import AVFoundation

/// The device's own voices: which one reads a line, and the line rendered to a sound. Rendered speech plays through the
/// same player as the cast's recordings, so it goes on with the screen locked, keeps one speed control and can be made
/// ready ahead of its line. Nothing is sent anywhere.
@MainActor
final class NarrationSpeech {
    enum Rendering: Sendable {
        case sound(Data)
        /// No voice on the device speaks the line's language.
        case noVoice
        /// The system gave no usable sound. The line can still be spoken directly.
        case failed
    }

    private var casting: Task<NarrationCasting, Never>?
    private var synthesizer: AVSpeechSynthesizer?
    /// The rendering before this one: a synthesizer renders one line at a time.
    private var last: Task<Data?, Never>?

    /// Looks at the installed voices again for the next line: the person may have just added one in Settings.
    func refreshVoices() {
        casting = nil
    }

    func render(_ line: NarrationLine) async -> Rendering {
        guard let sound = await cast().sound(for: line) else { return .noVoice }
        let before = last
        let task = Task { () -> Data? in
            _ = await before?.value
            guard !Task.isCancelled else { return nil }
            return await self.write(line.text, sound)
        }
        last = task
        let data = await withTaskCancellationHandler { await task.value } onCancel: { task.cancel() }
        return data.map(Rendering.sound) ?? .failed
    }

    /// The line for `AVSpeechSynthesizer.speak`, when it could not be rendered; nil without a voice for it.
    func utterance(for line: NarrationLine, speed: NarrationSpeed) async -> AVSpeechUtterance? {
        await cast().sound(for: line).map { Self.utterance(line.text, $0, speed: speed.rawValue) }
    }

    /// Listing the voices asks another process and can take a moment, so it happens off the main thread.
    private func cast() async -> NarrationCasting {
        if let casting { return await casting.value }
        let task = Task.detached(priority: .userInitiated) {
            NarrationCasting(voices: Self.installedVoices(),
                             preferredLanguages: [AVSpeechSynthesisVoice.currentLanguageCode()] + Locale.preferredLanguages)
        }
        casting = task
        return await task.value
    }

    private func write(_ text: String, _ sound: NarrationSound) async -> Data? {
        let synthesizer = self.synthesizer ?? AVSpeechSynthesizer()
        self.synthesizer = synthesizer
        let collector = SpeechCollector()
        let utterance = Self.utterance(text, sound, speed: 1)
        let limit = Task {
            // Rendering is many times quicker than speaking; past this the synthesizer is stuck.
            try? await Task.sleep(for: .seconds(6 + Double(text.count) * 0.03))
            if !Task.isCancelled { collector.giveUp() }
        }
        let wave = await withCheckedContinuation { (answer: CheckedContinuation<WaveSound?, Never>) in
            collector.start(answer)
            Self.write(utterance, with: synthesizer, into: collector)
        }
        limit.cancel()
        // One that gave nothing may be stuck: the next line gets a new one.
        if wave == nil { self.synthesizer = nil }
        return wave?.data
    }

    /// Outside the main actor, because the synthesizer calls back on a thread of its own.
    private nonisolated static func write(_ utterance: AVSpeechUtterance, with synthesizer: AVSpeechSynthesizer,
                                          into collector: SpeechCollector) {
        synthesizer.write(utterance) { buffer in
            collector.take(buffer)
        }
    }

    private nonisolated static func utterance(_ text: String, _ sound: NarrationSound, speed: Double) -> AVSpeechUtterance {
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = AVSpeechSynthesisVoice(identifier: sound.voice)
        utterance.pitchMultiplier = Float(sound.pitch)
        utterance.volume = Float(sound.volume)
        let rate = AVSpeechUtteranceDefaultSpeechRate * Float(sound.rate * speed)
        utterance.rate = min(max(rate, AVSpeechUtteranceMinimumSpeechRate), AVSpeechUtteranceMaximumSpeechRate)
        return utterance
    }

    private nonisolated static func installedVoices() -> [NarrationVoice] {
        AVSpeechSynthesisVoice.speechVoices().map { voice in
            let quality: NarrationVoice.Quality
            switch voice.quality {
            case .premium: quality = .premium
            case .enhanced: quality = .enhanced
            default: quality = .standard
            }
            let traits: AVSpeechSynthesisVoice.Traits = [.isNoveltyVoice, .isPersonalVoice]
            return NarrationVoice(identifier: voice.identifier, name: voice.name, language: voice.language,
                                  quality: quality, isUnsuitable: !voice.voiceTraits.isDisjoint(with: traits))
        }
    }
}

/// Gathers the buffers `AVSpeechSynthesizer.write` renders; an empty buffer ends the line.
private final class SpeechCollector: @unchecked Sendable {
    private let lock = NSLock()
    private var sound: WaveSound?
    private var isBroken = false
    private var answer: CheckedContinuation<WaveSound?, Never>?

    func start(_ answer: CheckedContinuation<WaveSound?, Never>) {
        lock.lock()
        defer { lock.unlock() }
        self.answer = answer
    }

    func take(_ buffer: AVAudioBuffer) {
        guard let buffer = buffer as? AVAudioPCMBuffer else { return finish(broken: true) }
        guard buffer.frameLength > 0 else {
            lock.lock()
            let hasSound = sound != nil
            lock.unlock()
            if hasSound { return finish(broken: false) }
            // An empty buffer before any sound: words with nothing to say ("…"), or a voice still starting up.
            DispatchQueue.global(qos: .userInitiated).asyncAfter(deadline: .now() + 1) { [weak self] in
                self?.finishIfSilent()
            }
            return
        }
        lock.lock()
        defer { lock.unlock() }
        add(buffer)
    }

    func giveUp() {
        finish(broken: true)
    }

    private func finishIfSilent() {
        lock.lock()
        let isSilent = sound == nil
        lock.unlock()
        if isSilent { finish(broken: true) }
    }

    private func finish(broken: Bool) {
        lock.lock()
        let waiting = answer
        answer = nil
        let result = broken || isBroken ? nil : sound
        lock.unlock()
        waiting?.resume(returning: result)
    }

    /// Voices differ in how they write their samples. An unknown way is not guessed at.
    private func add(_ buffer: AVAudioPCMBuffer) {
        let rate = Int(buffer.format.sampleRate)
        var sound = self.sound ?? WaveSound(sampleRate: rate)
        guard rate > 0, sound.sampleRate == rate else {
            isBroken = true
            return
        }
        let frames = 0..<Int(buffer.frameLength)
        let stride = buffer.stride
        if let channels = buffer.int16ChannelData {
            let samples = channels[0]
            sound.append(frames.lazy.map { samples[$0 * stride] })
        } else if let channels = buffer.floatChannelData {
            let samples = channels[0]
            sound.append(floats: frames.lazy.map { samples[$0 * stride] })
        } else if let channels = buffer.int32ChannelData {
            let samples = channels[0]
            sound.append(frames.lazy.map { Int16(truncatingIfNeeded: samples[$0 * stride] >> 16) })
        } else {
            isBroken = true
            return
        }
        self.sound = sound
    }
}
