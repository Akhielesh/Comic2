import AVFoundation
import Speech

/// The microphone of one take. The audio session and the engine wait for the audio hardware, so all of it runs on Read
/// to me's queue, in order and never on the main thread: closing one take always comes before opening the next.
///
/// The sound comes from the device's own microphone, also with AirPods in: that one starts at once and hears better than
/// a headset's call quality, and the person is holding the device.
final class DictationMicrophone: NSObject, @unchecked Sendable {
    enum Opening: Sendable {
        case open
        /// The device has none.
        case missing
        /// A call or another app has it.
        case busy
    }

    enum Loss: Sendable {
        case interrupted
        case unplugged
    }

    /// A headset that keeps connecting and leaving would start the engine again for ever.
    private static let mostRestarts = 8

    private let queue = NarrationSession.queue
    private let sink: DictationSink
    private let report: @Sendable (Loss) -> Void

    // Only on `queue`.
    private var isOpen = false
    private var engine: AVAudioEngine?
    private var restarts = 0
    private var before: (category: AVAudioSession.Category, mode: AVAudioSession.Mode,
                         options: AVAudioSession.CategoryOptions)?

    init(sink: DictationSink, report: @escaping @Sendable (Loss) -> Void) {
        self.sink = sink
        self.report = report
    }

    /// `voiceOverSpeaks`: the recording category silences the rest of the device, VoiceOver too, and the person still
    /// has to find the buttons.
    func open(voiceOverSpeaks: Bool) async -> Opening {
        await withCheckedContinuation { answer in
            queue.async { answer.resume(returning: self.start(voiceOverSpeaks: voiceOverSpeaks)) }
        }
    }

    /// `tail`: the sound of the last word is still on its way when someone taps Done. `keepsSession`: Read to me has it
    /// next, or the system took it already.
    func close(after tail: Double = 0, keepsSession: Bool, then: (@Sendable () -> Void)? = nil) {
        let close: @Sendable () -> Void = {
            self.stop(keepsSession: keepsSession)
            then?()
        }
        // Without a wait it takes its place in the line at once: what comes next may need the session.
        if tail > 0 { queue.asyncAfter(deadline: .now() + tail, execute: close) } else { queue.async(execute: close) }
    }

    // MARK: On the queue

    private func start(voiceOverSpeaks: Bool) -> Opening {
        let session = AVAudioSession.sharedInstance()
        before = (session.category, session.mode, session.categoryOptions)
        do {
            if voiceOverSpeaks {
                let isBuiltIn = session.currentRoute.outputs.allSatisfy { $0.portType == .builtInSpeaker }
                try session.setCategory(.playAndRecord, mode: .default,
                                        options: isBuiltIn ? .defaultToSpeaker : .allowBluetoothA2DP)
            } else {
                try session.setCategory(.record, mode: .measurement)
            }
            guard session.isInputAvailable else {
                restoreCategory()
                return .missing
            }
            try? session.setAllowHapticsAndSystemSoundsDuringRecording(true)
            try session.setActive(true)
        } catch {
            restoreCategory()
            return .busy
        }
        isOpen = true
        listen(to: session)
        guard startEngine() else {
            stop(keepsSession: false)
            return .busy
        }
        return .open
    }

    /// Each start has an engine of its own: one that ran keeps the format of the microphone it had.
    private func startEngine() -> Bool {
        let engine = AVAudioEngine()
        let input = engine.inputNode
        // While a microphone connects, or another app has it, its format is empty, and a tap on it would end the app.
        guard Self.isUsable(input.inputFormat(forBus: 0)), Self.isUsable(input.outputFormat(forBus: 0)) else {
            return false
        }
        // No format: the input's own, whatever it is by now. One that differs would end the app as well.
        input.installTap(onBus: 0, bufferSize: 4_096, format: nil, block: sink.tap)
        engine.prepare()
        do {
            try engine.start()
        } catch {
            input.removeTap(onBus: 0)
            return false
        }
        self.engine = engine
        NotificationCenter.default.addObserver(self, selector: #selector(configurationChanged(_:)),
                                               name: .AVAudioEngineConfigurationChange, object: engine)
        return true
    }

    private static func isUsable(_ format: AVAudioFormat) -> Bool {
        format.sampleRate > 0 && format.channelCount > 0
    }

    private func stopEngine() {
        guard let engine else { return }
        NotificationCenter.default.removeObserver(self, name: .AVAudioEngineConfigurationChange, object: engine)
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        self.engine = nil
    }

    /// The hardware changed under the engine, which has stopped by itself.
    private func startAgain(attempt: Int = 0) {
        guard isOpen else { return }
        if attempt == 0 { restarts += 1 }
        guard restarts <= Self.mostRestarts, attempt < 4 else {
            report(.unplugged)
            return
        }
        guard !startEngine() else { return }
        queue.asyncAfter(deadline: .now() + 0.25) { [weak self] in
            guard let self, self.engine == nil else { return }
            self.startAgain(attempt: attempt + 1)
        }
    }

    private func stop(keepsSession: Bool) {
        guard isOpen else { return }
        isOpen = false
        NotificationCenter.default.removeObserver(self)
        stopEngine()
        if !keepsSession {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
        restoreCategory()
    }

    private func restoreCategory() {
        guard let before else { return }
        try? AVAudioSession.sharedInstance().setCategory(before.category, mode: before.mode, options: before.options)
        self.before = nil
    }

    // MARK: What the system says, on any thread

    private func listen(to session: AVAudioSession) {
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(interruptionChanged(_:)),
                           name: AVAudioSession.interruptionNotification, object: session)
        center.addObserver(self, selector: #selector(routeChanged(_:)),
                           name: AVAudioSession.routeChangeNotification, object: session)
        center.addObserver(self, selector: #selector(servicesReset(_:)),
                           name: AVAudioSession.mediaServicesWereResetNotification, object: session)
    }

    @objc private func configurationChanged(_ notice: Notification) {
        guard let changed = notice.object as? AVAudioEngine else { return }
        let id = ObjectIdentifier(changed)
        // Later and elsewhere: an engine must not go away inside its own notification.
        queue.async { [weak self] in
            guard let self, let engine = self.engine, ObjectIdentifier(engine) == id else { return }
            self.stopEngine()
            self.startAgain()
        }
    }

    @objc private func interruptionChanged(_ notice: Notification) {
        guard let raw = notice.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              AVAudioSession.InterruptionType(rawValue: raw) == .began else { return }
        report(.interrupted)
    }

    @objc private func routeChanged(_ notice: Notification) {
        guard let raw = notice.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
              AVAudioSession.RouteChangeReason(rawValue: raw) == .oldDeviceUnavailable,
              let old = notice.userInfo?[AVAudioSessionRouteChangePreviousRouteKey] as? AVAudioSessionRouteDescription
        else { return }
        // Only the microphone in use matters: headphones coming out take nothing from a take.
        let had = Set(old.inputs.map(\.uid))
        let has = Set(AVAudioSession.sharedInstance().currentRoute.inputs.map(\.uid))
        if !had.isEmpty, had.isDisjoint(with: has) { report(.unplugged) }
    }

    @objc private func servicesReset(_ notice: Notification) {
        report(.unplugged)
    }
}

/// Where the microphone's sound goes: to the recognition under way, which another language, or another microphone,
/// replaces in the middle of a take. The engine calls it on a thread of its own.
final class DictationSink: @unchecked Sendable {
    private let lock = NSLock()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var format: AVAudioFormat?
    private var hasAsked = false
    private let level: @Sendable (Double) -> Void
    private let formatChanged: @Sendable () -> Void

    init(level: @escaping @Sendable (Double) -> Void, formatChanged: @escaping @Sendable () -> Void) {
        self.level = level
        self.formatChanged = formatChanged
    }

    /// Made here, so it belongs to no actor: the engine is on none.
    var tap: AVAudioNodeTapBlock {
        { [weak self] buffer, _ in self?.take(buffer) }
    }

    func send(to request: SFSpeechAudioBufferRecognitionRequest?) {
        lock.lock()
        defer { lock.unlock() }
        self.request = request
        format = nil
        hasAsked = false
    }

    /// There is no more sound: the recogniser finishes what it has.
    func endAudio() {
        lock.lock()
        defer { lock.unlock() }
        request?.endAudio()
    }

    private func take(_ buffer: AVAudioPCMBuffer) {
        guard buffer.frameLength > 0 else { return }
        let asks = append(buffer)
        level(DictationLevel.level(power: Self.power(of: buffer)))
        if asks { formatChanged() }
    }

    /// One recognition takes one format. Sound in another is held back until there is a new one; true asks for it, once.
    private func append(_ buffer: AVAudioPCMBuffer) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard let request else { return false }
        if let format, format.sampleRate != buffer.format.sampleRate
            || format.channelCount != buffer.format.channelCount {
            let asks = !hasAsked
            hasAsked = true
            return asks
        }
        format = buffer.format
        request.append(buffer)
        return false
    }

    private static func power(of buffer: AVAudioPCMBuffer) -> Double {
        guard let samples = buffer.floatChannelData?[0] else { return 0 }
        let count = Int(buffer.frameLength)
        var sum = 0.0
        // Every fourth is plenty for a sign of life.
        for index in stride(from: 0, to: count, by: 4) {
            let sample = Double(samples[index * buffer.stride])
            sum += sample * sample
        }
        return sum * 4 / Double(count)
    }
}
