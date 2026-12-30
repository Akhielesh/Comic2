import Foundation

/// The transport every app client uses (D6). Release builds and devices always use the network. A Debug simulator
/// build launched by a UI test with `COMIC_UI_TEST_SCENARIO` (scenario JSON, described in
/// `Kit/Core/ScriptedTransport.swift`) answers from that scenario instead, so UI tests never depend on production or a
/// sleeping backend. The `release` check asserts that neither the scenario key nor `ScriptedTransport` is in the Release
/// binary.
enum AppTransport {
    static let shared: any HTTPTransport = make()
    /// For answers that are heard as they arrive, from the same scenario.
    static let streams: any EventStreamTransport = shared as? any EventStreamTransport ?? URLSessionEventStreams.shared

    private static func make() -> any HTTPTransport {
        #if DEBUG && targetEnvironment(simulator)
        if let scenario = ProcessInfo.processInfo.environment["COMIC_UI_TEST_SCENARIO"] {
            do {
                return try ScriptedTransport(json: Data(scenario.utf8))
            } catch {
                // A UI test passed a broken scenario: stop at once with the reason instead of reaching the network.
                fatalError("COMIC_UI_TEST_SCENARIO: \(error)")
            }
        }
        #endif
        return URLSessionTransport.shared
    }
}
