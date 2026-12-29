import Foundation

/// The reading places in the account, for the person of `AccountScenario`. Every question goes to one address, so the
/// answers come in the order a test asks: the Reading page opens, the switch goes on, the page opens again, and the
/// switch goes off.
enum ReadingSyncScenario {
    static var routes: [[String: Any]] {
        [[
            "method": "POST", "host": "bdjfmxfmhqhzvgrhbbzm.supabase.co", "path": "/rest/v1/rpc/comic_reader_library",
            "steps": [answer(isOn: false, epoch: nil), answer(isOn: true, epoch: consent),
                      answer(isOn: true, epoch: consent), answer(isOn: false, epoch: ended)]
        ]]
    }

    private static let consent = "cccccccc-dddd-4eee-8fff-000000000001"
    private static let ended = "cccccccc-dddd-4eee-8fff-000000000002"

    /// While it is on, the account has a place from another device.
    private static func answer(isOn: Bool, epoch: String?) -> [String: Any] {
        let place: [String: Any] = [
            "slug": AccountScenario.lighthouseSlug, "page": 4, "lastPage": 12, "revision": 3,
            "at": Int(Date().timeIntervalSince1970 * 1_000)
        ]
        let body: [String: Any] = [
            "enabled": isOn, "epoch": epoch ?? NSNull(), "reads": isOn ? [place] : [[String: Any]]()
        ]
        return ["status": 200, "body": body]
    }
}
