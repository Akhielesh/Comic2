import Foundation
import XCTest

/// The account in UI tests: an invented person (Mira Vale), their comics, and the account service's scripted answers.
enum AccountScenario {
    /// A session that starts signed in, or with the two-step code still due (Account/AccountUITestSeam.swift).
    static let accountKey = "COMIC_UI_TEST_ACCOUNT"
    /// `passes` answers the person check with a made-up token, `fails` that it could not run.
    static let personCheckKey = "COMIC_UI_TEST_PERSON_CHECK"

    static let marketID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"
    static let lighthouseID = "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff"
    /// Where it is published.
    static let lighthouseSlug = "Li3gHt5hOuSe7gRdN"

    private static let service = "bdjfmxfmhqhzvgrhbbzm.supabase.co"
    private static let api = "dreamstreamstudio.ai"

    static func json(_ routes: [[String: Any]]) throws -> String {
        String(decoding: try JSONSerialization.data(withJSONObject: ["routes": routes]), as: UTF8.self)
    }

    static func signIn(_ steps: [[String: Any]]) -> [String: Any] {
        ["method": "POST", "host": service, "path": "/auth/v1/token", "steps": steps]
    }

    static let wrongPassword: [String: Any] = [
        "status": 400, "body": ["code": 400, "error_code": "invalid_credentials", "msg": "Invalid login credentials"]
    ]

    static func session(twoStep: Bool = false) -> [String: Any] {
        let claims = Data(#"{"aal":"\#(twoStep ? "aal2" : "aal1")"}"#.utf8).base64EncodedString()
            .replacingOccurrences(of: "=", with: "")
        return ["status": 200, "body": [
            "access_token": "e30.\(claims).signature", "refresh_token": "ui-test-refresh", "token_type": "bearer",
            "expires_in": 3600, "user": mira(twoStep: twoStep)
        ] as [String: Any]]
    }

    private static func mira(twoStep: Bool) -> [String: Any] {
        let factors: [[String: Any]] = twoStep
            ? [["id": "factor-1", "factor_type": "totp", "status": "verified"]] : []
        return [
            "id": "11111111-2222-4333-8444-555555555555", "email": "mira@example.com",
            "email_confirmed_at": "2026-12-01T10:00:00Z",
            "user_metadata": ["username": "mira_draws", "first_name": "Mira", "last_name": "Vale"],
            "app_metadata": ["provider": "email", "providers": ["email"]],
            "factors": factors
        ]
    }

    static let wrongCode: [String: Any] = [
        "status": 422, "body": ["code": 422, "error_code": "mfa_verification_failed", "msg": "Invalid TOTP code entered"]
    ]

    /// The two-step code: which authenticator apps there are, the challenge and what each code sent is answered.
    static func code(_ answers: [[String: Any]]) -> [[String: Any]] {
        [
            ["method": "GET", "host": service, "path": "/auth/v1/user",
             "steps": [["status": 200, "body": mira(twoStep: true)] as [String: Any]]],
            ["method": "POST", "host": service, "path": "/auth/v1/factors/factor-1/challenge",
             "steps": [["status": 200, "body": ["id": "challenge-1"]] as [String: Any]]],
            ["method": "POST", "host": service, "path": "/auth/v1/factors/factor-1/verify",
             "steps": answers]
        ]
    }

    /// Two comics: the older one waits for Mira, so it comes first.
    static var comics: [[String: Any]] {
        comics(market: ["v": 1, "attention": "approval", "working": false, "stage": stage(next: "review_estimate")])
    }

    /// Two comics: the last two pages of the older one are being drawn, and neither waits for Mira.
    static var comicsBeingDrawn: [[String: Any]] {
        comics(market: ["v": 1, "working": true, "stage": stage(drawing: 2, next: "watch_drawing")])
    }

    /// Two of four pages are drawn.
    private static func stage(drawing: Int = 0, next: String) -> [String: Any] {
        ["v": 1, "stage": "draw", "done": ["story", "style", "plan"], "pages": 4, "planned": 4, "drawn": 2,
         "current": 2, "outOfDate": 0, "drawing": drawing, "withheld": 0, "failed": 0, "redrawing": 0,
         "redrawFailed": 0, "looks": 0, "paused": false, "next": next]
    }

    private static func comics(market activity: [String: Any]) -> [[String: Any]] {
        [
            table("projects", rows: [
                ["id": lighthouseID, "name": "The Lighthouse Garden", "is_public": true, "slug": lighthouseSlug,
                 "updated_at": "2026-12-20T09:41:07.123456+00:00"],
                ["id": marketID, "name": "Night Market", "is_public": false,
                 "updated_at": "2026-12-19T09:41:07.123456+00:00", "pages": 4, "drawn": 2]
            ]),
            table("comic_docs", rows: [
                ["project_id": marketID, "listing": ["activity": activity]]
            ]),
            table("profiles", rows: [["username": "mira_draws"]]),
            ["method": "GET", "host": api, "path": "/api/account/deletion",
             "steps": [["status": 200, "body": ["available": true, "state": "none"] as [String: Any]] as [String: Any]]]
        ]
    }

    /// What the server answers when Night Market is asked for to be read.
    static func marketReading(_ step: [String: Any]) -> [String: Any] {
        ["method": "GET", "host": api, "path": "/api/comic/projects/\(marketID)/reading", "steps": [step]]
    }

    /// Night Market with its first two pages, of the four it will have, and the place they are kept in. With `reports` the
    /// server takes reports about its pictures.
    static func marketPages(_ picture: Data, reports: Bool = false) -> [[String: Any]] {
        let folder = "pub/own0123456789abcdef012/"
        let signed = "/storage/v1/object/sign/comic-assets/"
        func page(_ number: Int, _ words: String) -> [String: Any] {
            let asset: [String: Any] = ["path": "\(folder)page-\(number).webp", "source": "generated", "at": 0]
            let line: [String: Any] = ["id": "ln_\(number)", "kind": "caption", "text": words]
            return ["id": "pg_\(number)", "n": number, "summary": "",
                    "render": ["status": "ready", "history": [] as [Any], "asset": asset] as [String: Any],
                    "panels": [["id": "pn_\(number)", "lines": [line]] as [String: Any]]]
        }
        let doc: [String: Any] = [
            "id": "publication", "brief": ["title": "Night Market", "logline": ""],
            "format": ["kind": "comic", "language": "en", "lettering": "in_art", "pageAspect": "2:3"],
            "pages": [page(1, "The lanterns wake first."), page(2, "Then the stalls.")]
        ]
        var urls: [String: String] = [:]
        for number in [1, 2] {
            urls["\(folder)page-\(number).webp"] = "https://\(service)\(signed)page-\(number).webp?token=ui-test"
        }
        var answer: [String: Any] = [
            "v": 1, "version": "0011223344556677", "urls": urls, "linksLastSec": 150, "doc": doc,
            "comic": ["id": marketID, "title": "Night Market", "description": "", "aspect": "2:3", "pageCount": 4,
                      "drawnPages": 2, "languages": ["en"], "defaultLang": "en", "webOnly": false] as [String: Any]
        ]
        if reports { answer["reports"] = true }
        return [marketReading(["status": 200, "body": answer])] + [1, 2].map { number in
            ["method": "GET", "host": service, "path": "\(signed)page-\(number).webp",
             "steps": [["status": 200, "base64": picture.base64EncodedString()] as [String: Any]]]
        }
    }

    /// The server says that this is an under-13 account.
    static var youngCreator: [String: Any] {
        ["method": "GET", "host": api, "path": "/api/comic/caps",
         "steps": [["status": 200, "body": ["caps": ["youngCreator": true]]] as [String: Any]]]
    }

    static func table(_ name: String, rows: [[String: Any]]) -> [String: Any] {
        table(name, method: "GET", steps: [["status": 200, "body": rows]])
    }

    static func table(_ name: String, method: String, steps: [[String: Any]]) -> [String: Any] {
        ["method": method, "host": service, "path": "/rest/v1/\(name)", "steps": steps]
    }

    /// What My comics reads of the table, answer by answer. The Library reads the community's comics at the same address,
    /// and would take one of them.
    static func ownTable(_ name: String, steps: [[String: Any]]) -> [String: Any] {
        table(name, method: "GET", steps: steps).merging(["query": "user_id=eq."]) { _, new in new }
    }

    static func table(_ name: String, status: Int) -> [String: Any] {
        table(name, method: "GET", steps: [["status": status, "body": [String: Any]()]])
    }
}

extension XCUIApplication {
    /// A card of My comics.
    func myComic(_ id: String) -> XCUIElement {
        buttons["myComics.comic.\(id)"]
    }

    /// The step a card of My comics offers.
    func myComicNextStep(_ id: String) -> XCUIElement {
        buttons["myComics.next.\(id)"]
    }

    /// Read on a card of My comics.
    func myComicRead(_ id: String) -> XCUIElement {
        buttons["myComics.read.\(id)"]
    }
}

extension XCUIAccessibilityAuditIssue {
    /// The audit's Dynamic Type check sets every text size in turn. A list lets go of the rows that larger text moves off
    /// the screen, and the check then calls their words "partially unsupported". Any other report of the check still
    /// fails, and `ProfileAndSecurityTests` checks at the largest size that the rows of these pages grow.
    @MainActor
    var isListRowMovedOffScreen: Bool {
        auditType == .dynamicType && compactDescription.contains("partially")
    }
}
