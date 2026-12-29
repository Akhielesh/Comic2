import Foundation

/// The one control that keeps a comic offline, on the comic's page. It has the same place and size in every state: what
/// it says changes, and what a tap does.
public struct OfflineControlFace: Equatable, Sendable {
    public enum Symbol: Equatable, Sendable {
        case download, waiting, partly, kept
        /// A ring, filled so far, around the sign for Stop.
        case progress(Double)
    }

    public enum Tap: Equatable, Sendable {
        /// Asks for the size, and then the person.
        case keep
        case stop
        /// A menu headed by `heading`.
        case menu(heading: String, [Item])
    }

    public enum Item: String, Equatable, Identifiable, Sendable {
        case finish, stop, remove

        public var id: Self { self }
        public var title: String {
            switch self {
            case .finish: return "Finish downloading"
            case .stop: return "Stop downloading"
            case .remove: return "Remove download"
            }
        }
    }

    public let title: String
    public let symbol: Symbol
    public let tap: Tap
    public let isEnabled: Bool
    /// What VoiceOver says, where the title is short for it.
    public let label: String
    public let value: String
    public let hint: String

    private init(_ title: String, _ symbol: Symbol, _ tap: Tap, isEnabled: Bool = true, label: String? = nil,
                 value: String = "", hint: String = "") {
        self.title = title
        self.symbol = symbol
        self.tap = tap
        self.isEnabled = isEnabled
        self.label = label ?? title
        self.value = value
        self.hint = hint
    }

    /// `isChecking` while the size is being asked for, `bytes` what the comic takes on this device, and `isOutOfRoom`
    /// when its download stopped because the device is full.
    public init(_ state: OfflineState, bytes: Int, isChecking: Bool, isOffline: Bool, isOutOfRoom: Bool,
                device: String) {
        if isChecking {
            self.init("Checking…", .download, .keep, isEnabled: false, label: "Checking the size…")
            return
        }
        switch state {
        case .notKept:
            // Without a connection there is nothing it could do; the line under it says how the comic stands.
            self.init("Keep offline", .download, .keep, isEnabled: !isOffline,
                      hint: isOffline ? "" : "Shows the size before anything downloads.")
        case .downloading(let done, let total, .allowed):
            let percent = "\(OfflineWords.percent(done, of: total))%"
            self.init("Stop · " + percent, .progress(Double(done) / Double(max(1, total))), .stop,
                      label: "Stop downloading", value: percent)
        case .downloading(_, _, .needsWiFi):
            self.init("Waiting for Wi-Fi", .waiting, .menu(heading: "It downloads once you’re on Wi-Fi.", [.stop]))
        case .downloading(_, _, .needsConnection):
            self.init("Waiting", .waiting, .menu(heading: "It downloads once you’re connected.", [.stop]),
                      label: "Waiting for a connection")
        case .unfinished:
            let reason = isOutOfRoom ? "There isn’t enough room on this \(device)." : "Part of it hasn’t downloaded."
            self.init("Partly kept", .partly, .menu(heading: reason, [.finish, .remove]), value: reason)
        case .kept:
            let size = OfflineWords.size(bytes)
            self.init("Kept offline", .kept, .menu(heading: "\(size) on this \(device)", [.remove]), value: size)
        }
    }
}
