import AVFoundation
import Speech
import UIKit

/// What a take listens with: this device's microphone and recogniser, or the words of a UI test.
@MainActor
protocol DictationEar: AnyObject {
    /// Asks for speech recognition when the person has not been asked yet. Nil when they allow it.
    func allowRecognition() async -> DictationTake.Ending?
    /// Only once recognition is allowed.
    func languages(asked: String?) async -> DictationLanguages
    /// The same for the microphone, once there is a language to listen for.
    func allowMicrophone() async -> DictationTake.Ending?
    /// Begins to listen. Nil once it does.
    func open(language: String, report: @escaping @MainActor (DictationSound) -> Void) async -> DictationTake.Ending?
    /// Goes on with a new recognition, in `language`. False when it cannot.
    func listen(in language: String) -> Bool
    /// The microphone closes; the last words may still come.
    func finish()
    /// Everything stops, whatever state it was in.
    func close()
    /// How long a take goes on with nothing new heard.
    var longestQuiet: Double { get }
}

extension DictationEar {
    var longestQuiet: Double { DictationTake.longestQuiet }
}

struct DictationLanguages: Sendable {
    /// The person's languages that work on this device, in their order.
    var running: [String] = []
    var supported: [String] = []
}

enum DictationSound: Sendable {
    case words(String, endsUtterance: Bool)
    case recognitionEnded
    /// The microphone changed: its sound needs a new recognition.
    case microphoneChanged
    case level(Double)
    case lost(DictationTake.Ending)
}

/// Speech recognition on the device, never on a server: `requiresOnDeviceRecognition`, and only where
/// `supportsOnDeviceRecognition` says so.
@MainActor
final class DictationDeviceEar: DictationEar {
    /// Making a recogniser takes a moment, and whether it runs on the device may take it another.
    private struct Recognisers: @unchecked Sendable {
        var byLanguage: [(language: String, recogniser: SFSpeechRecognizer)] = []
        var running: [String] { byLanguage.filter(\.recogniser.supportsOnDeviceRecognition).map(\.language) }
    }

    private var recognisers = Recognisers()
    private var microphone: DictationMicrophone?
    private var sink: DictationSink?
    private var task: SFSpeechRecognitionTask?
    private var report: (@MainActor (DictationSound) -> Void)?
    /// The results of a recognition that was replaced come to nothing.
    private var round = 0
    private var hasSession = false
    private var isAwaited = false
    private var wasInterrupted = false

    // MARK: Permission and languages

    /// First of all: Apple asks for the permission before anything else is done with speech recognition, and a recogniser
    /// made without it may say that it cannot run on the device.
    func allowRecognition() async -> DictationTake.Ending? {
        #if targetEnvironment(macCatalyst)
        // A Mac has dictation of its own in every field, and this build no microphone of its own there.
        return .unsupported
        #else
        // Somebody who said no to one is not asked for the other.
        let microphone = AVCaptureDevice.authorizationStatus(for: .audio)
        if microphone != .notDetermined, let ending = Self.ending(for: microphone) { return ending }
        let speech = SFSpeechRecognizer.authorizationStatus()
        return Self.ending(for: speech == .notDetermined ? await Self.askForSpeech() : speech)
        #endif
    }

    func languages(asked: String?) async -> DictationLanguages {
        let preferred = Locale.preferredLanguages
        let found = await Task.detached(priority: .userInitiated) { () -> (Recognisers, DictationLanguages) in
            let supported = SFSpeechRecognizer.supportedLocales().map(\.identifier)
            let candidates = DictationLanguage.candidates(asked: asked, preferred: preferred, supported: supported)
            var recognisers = Recognisers()
            for language in candidates.prefix(6) {
                guard let recogniser = SFSpeechRecognizer(locale: Locale(identifier: language)) else { continue }
                recognisers.byLanguage.append((language, recogniser))
            }
            for _ in 0..<3 where recognisers.running.isEmpty && !recognisers.byLanguage.isEmpty {
                try? await Task.sleep(for: .milliseconds(300))
            }
            return (recognisers, DictationLanguages(running: recognisers.running, supported: supported))
        }.value
        recognisers = found.0
        return found.1
    }

    func allowMicrophone() async -> DictationTake.Ending? {
        if AVCaptureDevice.authorizationStatus(for: .audio) == .notDetermined {
            _ = await AVCaptureDevice.requestAccess(for: .audio)
        }
        return Self.ending(for: AVCaptureDevice.authorizationStatus(for: .audio))
    }

    private static func ending(for status: AVAuthorizationStatus) -> DictationTake.Ending? {
        switch status {
        case .authorized: return nil
        case .restricted: return .unsupported
        default: return .refused
        }
    }

    private static func ending(for status: SFSpeechRecognizerAuthorizationStatus) -> DictationTake.Ending? {
        switch status {
        case .authorized: return nil
        case .restricted: return .unsupported
        default: return .refused
        }
    }

    /// The answer comes on any thread, so its handler belongs to no actor.
    private nonisolated static func askForSpeech() async -> SFSpeechRecognizerAuthorizationStatus {
        await withCheckedContinuation { answer in
            SFSpeechRecognizer.requestAuthorization { answer.resume(returning: $0) }
        }
    }

    // MARK: Listening

    func open(language: String, report: @escaping @MainActor (DictationSound) -> Void) async -> DictationTake.Ending? {
        self.report = report
        let sink = DictationSink(
            level: { [weak self] level in Task { @MainActor in self?.report?(.level(level)) } },
            formatChanged: { [weak self] in Task { @MainActor in self?.report?(.microphoneChanged) } }
        )
        let microphone = DictationMicrophone(sink: sink) { [weak self] loss in
            Task { @MainActor in self?.lost(loss) }
        }
        self.sink = sink
        self.microphone = microphone
        isAwaited = NarrationSession.lend()
        hasSession = true
        switch await microphone.open(voiceOverSpeaks: UIAccessibility.isVoiceOverRunning) {
        case .missing: return .noMicrophone
        case .busy: return .microphoneBusy
        case .open: break
        }
        // Closed again meanwhile: nothing to recognise.
        guard hasSession else { return .abandoned }
        return listen(in: language) ? nil : .unsupported
    }

    func listen(in language: String) -> Bool {
        round += 1
        task?.cancel()
        task = nil
        // Asked again each time: where it is false the system ignores `requiresOnDeviceRecognition`.
        guard let recogniser = recognisers.byLanguage.first(where: { $0.language == language })?.recogniser,
              recogniser.supportsOnDeviceRecognition else { return false }
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.requiresOnDeviceRecognition = true
        request.shouldReportPartialResults = true
        request.taskHint = .dictation
        request.addsPunctuation = true
        recogniser.queue = .main
        let round = round
        task = recogniser.recognitionTask(with: request, resultHandler: Self.handler { [weak self] sounds in
            guard let self, self.round == round else { return }
            for sound in sounds { self.report?(sound) }
        })
        sink?.send(to: request)
        return true
    }

    /// The recogniser calls it on its queue, the main one.
    private nonisolated static func handler(
        _ report: @escaping @MainActor @Sendable ([DictationSound]) -> Void
    ) -> @Sendable (SFSpeechRecognitionResult?, (any Error)?) -> Void {
        { result, error in
            var sounds: [DictationSound] = []
            if let result {
                sounds.append(.words(result.bestTranscription.formattedString,
                                     endsUtterance: result.speechRecognitionMetadata != nil))
            }
            // Apple's table for `SFSpeechRecognitionTask.error`: Siri or Dictation is disabled.
            if let error = error as NSError?, error.domain == "kLSRErrorDomain", error.code == 201 {
                sounds.append(.lost(.turnedOff))
            } else if error != nil || result?.isFinal == true {
                sounds.append(.recognitionEnded)
            }
            let heard = sounds
            MainActor.assumeIsolated { report(heard) }
        }
    }

    private func lost(_ loss: DictationMicrophone.Loss) {
        if loss == .interrupted { wasInterrupted = true }
        report?(.lost(loss == .interrupted ? .interrupted : .inputLost))
    }

    // MARK: The end

    func finish() {
        let sink = sink
        // The end of the last word is still on its way.
        microphone?.close(after: 0.2, keepsSession: keepsSession) { sink?.endAudio() }
    }

    func close() {
        round += 1
        report = nil
        task?.cancel()
        task = nil
        sink?.send(to: nil)
        guard hasSession else { return }
        hasSession = false
        microphone?.close(keepsSession: keepsSession)
        // Read to me asks for the session on the same queue, so it gets it once the microphone has let go.
        NarrationSession.giveBack(goesOn: !wasInterrupted)
    }

    private var keepsSession: Bool { isAwaited || wasInterrupted }
}
