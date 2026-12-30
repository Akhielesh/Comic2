import Foundation

/// The reading places in the account, for the person of `AccountScenario`. Every question goes to one address. Syncing is
/// off until a test turns it on, and then on until it is turned off; the Library and the Reading page may ask in between.
enum ReadingSyncScenario {
    static var routes: [[String: Any]] {
        [[
            "method": "POST", "host": "bdjfmxfmhqhzvgrhbbzm.supabase.co", "path": "/rest/v1/rpc/comic_reader_library",
            "steps": [answer(isOn: false, epoch: nil, until: "enable"),
                      answer(isOn: true, epoch: consent, until: "disable"), answer(isOn: false, epoch: ended)]
        ]]
    }

    private static let consent = "cccccccc-dddd-4eee-8fff-000000000001"
    private static let ended = "cccccccc-dddd-4eee-8fff-000000000002"

    /// While it is on, the account has a place from another device.
    private static func answer(isOn: Bool, epoch: String?, until action: String? = nil) -> [String: Any] {
        let place: [String: Any] = [
            "slug": AccountScenario.lighthouseSlug, "page": 4, "lastPage": 12, "revision": 3,
            "at": Int(Date().timeIntervalSince1970 * 1_000)
        ]
        let body: [String: Any] = [
            "enabled": isOn, "epoch": epoch ?? NSNull(), "reads": isOn ? [place] : [[String: Any]]()
        ]
        var step: [String: Any] = ["status": 200, "body": body]
        if let action { step["until"] = "\"\(action)\"" }
        return step
    }
}
