import Foundation

/// The usage in UI tests: an invented person's account, who pays for their drawings, and scripted answers about how much
/// is left.
enum UsageScenario {
    static func json(caps: [String: Any], allowance: [[String: Any]]) throws -> String {
        try AccountScenario.json(AccountScenario.comics + [
            route("/api/comic/caps", steps: [["status": 200, "body": ["caps": caps]]]),
            route("/api/usage/allowance", steps: allowance)
        ])
    }

    static let refused: [String: Any] = ["status": 500, "body": ["error": ["code": "INTERNAL"]]]

    static func left(_ percent: Int, pages: Int) -> [String: Any] {
        let units: [String: Any] = ["standardPages": pages, "draftPages": pages, "label": "not shown"]
        let answer: [String: Any] = [
            "enabled": true, "governed": true, "pctUsed": 100 - percent, "pctLeft": percent,
            "exhausted": percent == 0, "friendlyUnits": units
        ]
        return ["status": 200, "body": answer]
    }

    private static func route(_ path: String, steps: [[String: Any]]) -> [String: Any] {
        ["method": "GET", "host": "dreamstreamstudio.ai", "path": path, "steps": steps]
    }
}
