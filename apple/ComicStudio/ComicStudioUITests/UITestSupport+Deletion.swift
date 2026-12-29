import Foundation

/// Deleting the account in UI tests: a young creator with a plan, a server that says no first, and then the date.
enum DeletionScenario {
    private static let api = "dreamstreamstudio.ai"

    static let notice = "Your account is set to be deleted. Sign back in before January 28, 2027 to keep it."

    /// The first matching route answers, so these come before the ones every signed-in test has.
    static var routes: [[String: Any]] {
        [
            route("GET", "/api/comic/caps", [(200, ["caps": ["youngCreator": true]])]),
            route("GET", "/api/account/deletion", [(200, [
                "available": true, "state": "none", "details": ["paidPlan": true, "nurseries": 0, "classicPublic": 0]
            ])]),
            route("POST", "/api/account/deletion", [
                (503, ["error": ["message": "Not here yet.", "code": "NOT_AVAILABLE"]]),
                (200, ["available": true, "state": "scheduled", "requestedAt": "2026-12-29T09:41:07.123Z",
                       "purgeAfter": "2027-01-28T09:41:07.123Z"])
            ])
        ] + AccountScenario.comics
    }

    private static func route(_ method: String, _ path: String, _ answers: [(Int, [String: Any])]) -> [String: Any] {
        let steps: [[String: Any]] = answers.map { ["status": $0.0, "body": $0.1] }
        return ["method": method, "host": api, "path": path, "steps": steps]
    }
}
