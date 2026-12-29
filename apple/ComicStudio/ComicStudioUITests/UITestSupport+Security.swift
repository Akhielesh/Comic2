import Foundation

/// What the account answers on the Profile and Security pages, for the person of `AccountScenario`.
enum SecurityScenario {
    private static let service = "bdjfmxfmhqhzvgrhbbzm.supabase.co"
    private static let api = "dreamstreamstudio.ai"

    /// The @name is taken at the first try and free at the second. The new password is too weak at the first try.
    static var routes: [[String: Any]] {
        [
            route("GET", service, "/auth/v1/user", [answer(200, person)]),
            route("GET", api, "/api/account/studios", [
                answer(200, ["account": ["name": "Mira Vale", "username": "mira_draws"]])
            ]),
            route("PATCH", service, "/rest/v1/profiles", [
                answer(409, ["code": "23505", "message": "duplicate key value"]),
                answer(200, [["username": "mira_draws23"]])
            ]),
            route("PATCH", api, "/api/account/name", [answer(200, ["ok": true, "name": "Mira Vale Jr", "stream": false])]),
            route("PUT", service, "/auth/v1/user", [
                answer(422, ["code": 422, "error_code": "weak_password", "msg": "Password is known to be weak"]),
                answer(200, person)
            ]),
            route("POST", service, "/auth/v1/logout", [["status": 204]]),
            route("GET", service, "/rest/v1/user_devices", [answer(200, devices)])
        ]
    }

    /// The person has a photo. Taking it away is saved; the new one is refused at the first try and saved at the second.
    static var photo: [[String: Any]] {
        let folder = "comic-assets/11111111-2222-4333-8444-555555555555/"
        let address = "https://" + service + "/storage/v1/object/public/" + folder + "avatar-1.jpeg"
        return [
            route("GET", service, "/rest/v1/profiles", [
                answer(200, [["username": "mira_draws", "avatar_url": address]])
            ]),
            // The app gives a photo saved in a test this name (Account/AccountUITestSeam.swift).
            route("POST", service, "/storage/v1/object/" + folder + "avatar-0c7c7f5e-1a2b-4c3d-8e4f-5a6b7c8d9e0f.jpeg", [
                answer(200, ["Key": "avatar"])
            ]),
            route("PATCH", service, "/rest/v1/profiles", [
                answer(200, [["avatar_url": NSNull()]]),
                answer(403, ["message": "Not now"]),
                answer(200, [["avatar_url": "saved"]])
            ])
        ]
    }

    private static func route(_ method: String, _ host: String, _ path: String,
                              _ steps: [[String: Any]]) -> [String: Any] {
        ["method": method, "host": host, "path": path, "steps": steps]
    }

    private static func answer(_ status: Int, _ body: Any) -> [String: Any] {
        ["status": status, "body": body]
    }

    private static var person: [String: Any] {
        [
            "id": "11111111-2222-4333-8444-555555555555", "email": "mira@example.com",
            "email_confirmed_at": "2026-12-01T10:00:00Z",
            "user_metadata": ["username": "mira_draws", "first_name": "Mira", "last_name": "Vale"],
            "app_metadata": ["provider": "email", "providers": ["email"]],
            "factors": [[String: Any]]()
        ]
    }

    private static var devices: [[String: Any]] {
        let dates = ISO8601DateFormatter()
        func row(_ name: String, seen seconds: TimeInterval) -> [String: Any] {
            ["id": name, "device_id": name, "device_name": name, "user_agent": name,
             "last_seen": dates.string(from: Date().addingTimeInterval(-seconds)), "created_at": "2026-12-01T10:00:00+00:00"]
        }
        return [row("Mac · Chrome", seen: 600), row("iPad · Safari", seen: 3 * 24 * 3600),
                row("Windows · Edge", seen: 60 * 24 * 3600)]
    }
}
