import Observation
import UIKit

/// Dictation for the Studio's mics (`dictate`, docs/ios/README.md § 3; EXPERIENCE § 6.6): a small panel over the page
/// that listens, shows the words as they come and hands them to the page. One take at a time.
@MainActor
final class StudioDictation {
    private var take: DictationRun?

    func take(language: String?, over view: UIView) async -> DictationAnswer {
        guard take == nil else { return .cancelled }
        let run = DictationRun(ear: Self.ear())
        take = run
        defer { take = nil }
        return await run.answer(language: language, over: view)
    }

    /// The workspace is gone, or its page: nobody waits for the words.
    func cancel() {
        take?.end(.abandoned)
    }

    private static func ear() -> any DictationEar {
        #if DEBUG && targetEnvironment(simulator)
        if let scripted = DictationScriptedEar.asked { return scripted }
        #endif
        return DictationDeviceEar()
    }
}

/// One take under way: it carries out what `DictationTake` decides, and holds what the panel shows.
@MainActor
@Observable
final class DictationRun {
    private(set) var isListening = false
    private(set) var words = ""
    /// From 0 to 1.
    private(set) var level = 0.0
    private(set) var languages: [String] = []
    private(set) var language = ""
    /// Counts up as listening begins, for the haptic that says so.
    private(set) var beginnings = 0

    @ObservationIgnored private var take = DictationTake(asked: Date())
    @ObservationIgnored private let ear: any DictationEar
    @ObservationIgnored private let presenter = DictationPresenter()
    @ObservationIgnored private var answered: CheckedContinuation<DictationAnswer, Never>?
    @ObservationIgnored private var clock: Task<Void, Never>?
    @ObservationIgnored private var patience: Task<Void, Never>?
    @ObservationIgnored private var background: (any NSObjectProtocol)?
    /// Whether the screen stayed on already, before the take kept it on.
    @ObservationIgnored private var stayedAwake: Bool?

    private static let lastLanguage = "ComicStudio.dictation.language"

    init(ear: any DictationEar) {
        self.ear = ear
    }

    func answer(language asked: String?, over view: UIView) async -> DictationAnswer {
        await withCheckedContinuation { continuation in
            answered = continuation
            watchClock()
            // UIKit posts it on the main thread, and the take must be over before the app stops.
            background = NotificationCenter.default.addObserver(
                forName: UIScene.didEnterBackgroundNotification, object: view.window?.windowScene, queue: nil
            ) { [weak self] _ in
                MainActor.assumeIsolated { self?.end(.background) }
            }
            Task { await begin(asked: asked, over: view) }
        }
    }

    // MARK: The person

    func done() { end(.done) }

    func cancel() { end(.cancelled) }

    /// Another of the person's languages. What is heard already stays.
    func choose(_ chosen: String) {
        guard chosen != language, languages.contains(chosen) else { return }
        language = chosen
        UserDefaults.standard.set(chosen, forKey: Self.lastLanguage)
        listenAgain()
    }

    // MARK: The take

    private var isOver: Bool { answered == nil }

    /// After each wait the take may be over: then nothing comes up any more.
    private func begin(asked: String?, over view: UIView) async {
        if let refusal = await ear.allowRecognition() { return end(refusal) }
        guard !isOver else { return }
        let found = await ear.languages(asked: asked)
        guard !isOver else { return }
        let last = UserDefaults.standard.string(forKey: Self.lastLanguage)
        guard let first = DictationLanguage.first(asked: asked, last: last, running: found.running,
                                                  supported: found.supported) else { return end(.unsupported) }
        languages = found.running
        language = first
        if let refusal = await ear.allowMicrophone() { return end(refusal) }
        guard !isOver else { return }
        presenter.onClose = { [weak self] in self?.end(.closed) }
        // An alert of the page's own is up, or its window is gone.
        guard presenter.show(DictationPanel(run: self), over: view) else { return end(.abandoned) }
        await presenter.announce("Listening. Double-tap with two fingers when you are done.")
        guard !isOver else { return }
        let opened = language
        if let failure = await ear.open(language: opened, report: { [weak self] in self?.heard($0) }) {
            return end(failure)
        }
        guard !isOver else { return }
        take.microphoneOpened(at: Date())
        stayedAwake = UIApplication.shared.isIdleTimerDisabled
        UIApplication.shared.isIdleTimerDisabled = true
        isListening = true
        beginnings += 1
        watchClock()
        // Chosen while the microphone opened.
        if language != opened { listenAgain() }
    }

    private func heard(_ sound: DictationSound) {
        switch sound {
        case .words(let result, let endsUtterance):
            let step = take.heard(result, at: Date(), endsUtterance: endsUtterance)
            if words != take.words.text { words = take.words.text }
            carryOut(step)
        case .recognitionEnded:
            let step = take.recognitionEnded(at: Date())
            if step == .goOn, take.isListening, !ear.listen(in: language) { return end(.recognitionFailed) }
            carryOut(step)
        case .microphoneChanged:
            listenAgain()
        case .level(let new):
            let shown = DictationLevel.shown(new, after: level)
            if shown != level { level = shown }
        case .lost(let ending):
            end(ending)
        }
    }

    private func listenAgain() {
        guard take.isListening else { return }
        take.recognitionChanged(at: Date())
        if !ear.listen(in: language) { end(.recognitionFailed) }
    }

    /// Asks the take whether its time is up, only when it may be.
    private func watchClock() {
        clock?.cancel()
        clock = Task { [weak self] in
            while let wait = self?.take.wait(from: Date()) {
                try? await Task.sleep(for: .seconds(wait))
                guard !Task.isCancelled, let self else { return }
                if let ending = self.take.timesUp(at: Date()) { return self.end(ending) }
            }
        }
    }

    func end(_ ending: DictationTake.Ending) {
        carryOut(take.end(ending), animated: ending != .abandoned && ending != .background)
    }

    private func carryOut(_ step: DictationTake.Step, animated: Bool = true) {
        switch step {
        case .goOn:
            break
        case .awaitLastWords:
            clock?.cancel()
            presenter.close(animated: animated)
            ear.finish()
            patience = Task { [weak self] in
                try? await Task.sleep(for: .seconds(DictationTake.patience))
                guard !Task.isCancelled, let self else { return }
                self.carryOut(self.take.lastWordsCame())
            }
        case .answer(let answer):
            clock?.cancel()
            patience?.cancel()
            if let background { NotificationCenter.default.removeObserver(background) }
            ear.close()
            presenter.close(animated: animated)
            if let stayedAwake { UIApplication.shared.isIdleTimerDisabled = stayedAwake }
            answered?.resume(returning: answer)
            answered = nil
        }
    }
}
