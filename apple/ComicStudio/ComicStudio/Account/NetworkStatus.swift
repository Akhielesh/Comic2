import Foundation
import Network
import Observation

/// Whether the device has a network at all, so a screen can say "You're offline" at once instead of after a request
/// has failed. It never decides that a request will work.
@MainActor
@Observable
final class NetworkStatus {
    static let shared = NetworkStatus()

    private(set) var isOffline = false
    /// Low Data Mode: nothing is fetched that nobody asked for.
    private(set) var isLowData = false
    @ObservationIgnored private let monitor = NWPathMonitor()

    private init() {
        #if DEBUG && targetEnvironment(simulator)
        // A UI test's network is a script, whatever the simulator's own is: it is there unless the test says that it is not.
        if DebugLaunchRoute.isUITestLaunch {
            isOffline = ProcessInfo.processInfo.environment["COMIC_UI_TEST_NO_NETWORK"] == "1"
            return
        }
        #endif
        monitor.pathUpdateHandler = { [weak self] path in
            let offline = path.status == .unsatisfied
            let lowData = path.isConstrained
            Task { @MainActor [weak self] in
                guard let self else { return }
                if self.isOffline != offline { self.isOffline = offline }
                if self.isLowData != lowData { self.isLowData = lowData }
            }
        }
        monitor.start(queue: DispatchQueue(label: "ai.dreamstreamstudio.comicstudio.network"))
    }
}
