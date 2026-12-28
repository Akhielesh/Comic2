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
    private static let queue = DispatchQueue(label: "ai.dreamstreamstudio.comicstudio.narrator.session")

    private(set) var isActive = false
    private let report: @MainActor (Event) -> Void
    /// Which request the session's state answers; a later one leaves an earlier answer unused.
    private var request = 0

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
    }

    /// Whether the app may play now. Asking again while it may costs nothing.
    func activate() async -> Bool {
        if isActive { return true }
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
        return active
    }

    /// Gives the sound back, so music that was playing goes on.
    func deactivate() {
        request += 1
        isActive = false
        Self.queue.async {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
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
