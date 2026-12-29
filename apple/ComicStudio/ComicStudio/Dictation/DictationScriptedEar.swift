#if DEBUG && targetEnvironment(simulator)
import Foundation

/// The UI tests' voice: a simulator has no speech recognition on the device. `COMIC_UI_TEST_DICTATION` holds what is
/// heard, one result after another, with a bar between them ("A fox|A fox paints the moon"). It asks for no permission
/// and opens no microphone. Release builds hold none of this.
@MainActor
final class DictationScriptedEar: DictationEar {
    static var asked: DictationScriptedEar? {
        ProcessInfo.processInfo.environment["COMIC_UI_TEST_DICTATION"].map {
            DictationScriptedEar(results: $0.split(separator: "|").map(String.init))
        }
    }

    /// The voice stops after its script, and a busy test machine may need minutes for the taps that follow.
    let longestQuiet = 600.0

    private let results: [String]
    private var report: (@MainActor (DictationSound) -> Void)?
    private var speaking: Task<Void, Never>?

    private init(results: [String]) {
        self.results = results
    }

    func allowRecognition() async -> DictationTake.Ending? { nil }

    func languages(asked: String?) async -> DictationLanguages {
        DictationLanguages(running: ["en-US", "es-ES"], supported: ["en-US", "es-ES"])
    }

    func allowMicrophone() async -> DictationTake.Ending? { nil }

    func open(language: String, report: @escaping @MainActor (DictationSound) -> Void) async -> DictationTake.Ending? {
        self.report = report
        speaking = Task { [results] in
            for result in results {
                try? await Task.sleep(for: .milliseconds(200))
                guard !Task.isCancelled else { return }
                self.report?(.level(0.8))
                self.report?(.words(result, endsUtterance: false))
            }
        }
        return nil
    }

    func listen(in language: String) -> Bool { true }

    func finish() {
        Task { self.report?(.recognitionEnded) }
    }

    func close() {
        speaking?.cancel()
        report = nil
    }
}
#endif
