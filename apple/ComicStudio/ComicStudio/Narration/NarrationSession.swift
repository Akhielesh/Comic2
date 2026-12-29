import AVFoundation

/// The app's audio session while Read to me plays, and what the system says about it: a call or another app takes the
/// sound, the headphones come out, the audio service restarts.
@MainActor
final class NarrationSession: NSObject {
    enum Event: Sendable {
        case interrupted
        case interruptionEnded(goesOn: Bool)
        case outputLost
        case servicesReset
    }

    /// The audio session's calls wait for the audio hardware, so they run on this queue, in order, never on the main
    /// thread (Apple advises against activating a session there): on a simulator with no audio device they took
    /// seconds, and the reader stopped answering meanwhile.
    nonisolated static let queue = DispatchQueue(label: "ai.dreamstreamstudio.comicstudio.narrator.session")

    // Dictation records with the app's one audio session (Dictation/DictationMicrophone). Read to me waits as for a call.
    private static let lent = Notification.Name("ComicStudio.narrationSession.lent")
    private static let givenBack = Notification.Name("ComicStudio.narrationSession.givenBack")
    private static var isLent = false
    private static var isAwaited = false
    /// Read to me ended while it waited: nobody needs the session that the dictation leaves on for it.
    private static var isUnwanted = false

    private(set) var isActive = false
    private let report: @MainActor (Event) -> Void
    /// Which request the session's state answers; a later one leaves an earlier answer unused.
    private var request = 0
    private var waitsForDictation = false

    init(report: @escaping @MainActor (Event) -> Void) {
        self.report = report
        super.init()
        let center = NotificationCenter.default
        let session = AVAudioSession.sharedInstance()
        center.addObserver(self, selector: #selector(interruptionChanged(_:)),
                           name: AVAudioSession.interruptionNotification, object: session)
        center.addObserver(self, selector: #selector(routeChanged(_:)),
                           name: AVAudioSession.routeChangeNotification, object: session)
        center.addObserver(self, selector: #selector(servicesReset(_:)),
                           name: AVAudioSession.mediaServicesWereResetNotification, object: session)
        center.addObserver(self, selector: #selector(sessionLent(_:)), name: Self.lent, object: nil)
        center.addObserver(self, selector: #selector(sessionGivenBack(_:)), name: Self.givenBack, object: nil)
    }

    /// Pauses Read to me, in every window, until `giveBack`. True when it had the session.
    static func lend() -> Bool {
        isLent = true
        isAwaited = false
        isUnwanted = false
        NotificationCenter.default.post(name: lent, object: nil)
        return isAwaited
    }

    /// `goesOn`: false when the system took the sound from the dictation. It says itself when Read to me may go on.
    static func giveBack(goesOn: Bool) {
        isLent = false
        if isUnwanted { end() }
        isUnwanted = false
        if goesOn { NotificationCenter.default.post(name: givenBack, object: nil) }
    }

    /// Whether the app may play now. Asking again while it may costs nothing.
    func activate() async -> Bool {
        if isActive { return true }
        if Self.isLent { return false }
        request += 1
        let asked = request
        let active = await withCheckedContinuation { (answer: CheckedContinuation<Bool, Never>) in
            Self.queue.async {
                let session = AVAudioSession.sharedInstance()
                do {
                    try session.setCategory(.playback, mode: .spokenAudio)
                    try session.setActive(true)
                    answer.resume(returning: true)
                } catch {
                    answer.resume(returning: false)
                }
            }
        }
        if asked == request { isActive = active }
        return active && !Self.isLent
    }

    /// Gives the sound back, so music that was playing goes on.
    func deactivate() {
        request += 1
        isActive = false
        let wasWaiting = waitsForDictation
        waitsForDictation = false
        guard !Self.isLent else {
            if wasWaiting { Self.isUnwanted = true }
            return
        }
        Self.end()
    }

    private static func end() {
        queue.async {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
    }

    @objc private func sessionLent(_ notice: Notification) {
        let wasActive = isActive
        lost()
        guard wasActive else { return }
        waitsForDictation = true
        Self.isAwaited = true
        report(.interrupted)
    }

    @objc private func sessionGivenBack(_ notice: Notification) {
        guard waitsForDictation else { return }
        waitsForDictation = false
        report(.interruptionEnded(goesOn: true))
    }

    @objc private nonisolated func interruptionChanged(_ notice: Notification) {
        guard let raw = notice.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
        let options = AVAudioSession.InterruptionOptions(
            rawValue: notice.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
        )
        let goesOn = options.contains(.shouldResume)
        Task { @MainActor [weak self] in
            guard let self else { return }
            if type == .began {
                self.lost()
                self.report(.interrupted)
            } else {
                self.report(.interruptionEnded(goesOn: goesOn))
            }
        }
    }

    @objc private nonisolated func routeChanged(_ notice: Notification) {
        guard let raw = notice.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
              AVAudioSession.RouteChangeReason(rawValue: raw) == .oldDeviceUnavailable else { return }
        Task { @MainActor [weak self] in self?.report(.outputLost) }
    }

    @objc private nonisolated func servicesReset(_ notice: Notification) {
        Task { @MainActor [weak self] in
            self?.lost()
            self?.report(.servicesReset)
        }
    }

    /// The system took the session; the next line asks for it again.
    private func lost() {
        request += 1
        isActive = false
    }
}
