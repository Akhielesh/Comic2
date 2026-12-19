#if DEBUG
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Answers requests from a script instead of the network: Kit tests, and Debug simulator builds driven by a UI test
/// scenario (`Platform/UITestScenario.swift`). Compiled only in Debug (SwiftPM test builds define DEBUG); the
/// `release` check asserts that its name is not in the Release binary (D6).
///
/// Scenario JSON:
///
///     {"routes": [{"method": "GET", "host": "example.com", "path": "/a",
///                  "steps": [{"delayMs": 300},
///                            {"status": 503, "headers": {"Retry-After": "1"}},
///                            {"fail": "networkConnectionLost"},
///                            {"status": 200, "body": {"ok": true}}]}]}
///
/// - A route matches on method, host (any case) and percent-encoded path; the query is ignored. The first match wins.
/// - Each request takes the route's next step. A step with only `delayMs` waits, then the same request goes on to the
///   following step; a step may also carry `delayMs` with its answer. Once the steps run out, the last one repeats,
///   so it must answer.
/// - An answer is `status` with optional `headers` and either `body` (a JSON object or array, sent as JSON with
///   `Content-Type: application/json` unless a header says otherwise) or `text` (sent as it is), or `fail` with one of
///   `networkConnectionLost`, `notConnectedToInternet`, `timedOut`, `cannotConnectToHost`, `cannotFindHost`.
/// - A request no route matches gets a 404 with `{"error": {"code": "NOT_FOUND"}}`.
/// - `recorded()` lists each request's method, host, path and header names, never header values or bodies.
public actor ScriptedTransport: HTTPTransport {
    public struct Answer: Sendable, Equatable {
        public var status: Int
        public var headers: [String: String]
        public var body: Data

        public init(status: Int, headers: [String: String] = [:], body: Data = Data()) {
            self.status = status
            self.headers = headers
            self.body = body
        }
    }

    public struct Step: Sendable, Equatable {
        public var delayMs: Int
        public var answer: Answer?
        public var failure: URLError.Code?

        public static func wait(ms: Int) -> Step { Step(delayMs: ms, answer: nil, failure: nil) }
        public static func respond(_ status: Int, json: String = "", headers: [String: String] = [:],
                                   delayMs: Int = 0) -> Step {
            var headers = headers
            if !json.isEmpty, !headers.keys.contains(where: { $0.caseInsensitiveCompare("Content-Type") == .orderedSame }) {
                headers["Content-Type"] = "application/json"
            }
            return Step(delayMs: delayMs, answer: Answer(status: status, headers: headers, body: Data(json.utf8)),
                        failure: nil)
        }
        public static func fail(_ code: URLError.Code, delayMs: Int = 0) -> Step {
            Step(delayMs: delayMs, answer: nil, failure: code)
        }

        var answers: Bool { answer != nil || failure != nil }
    }

    public struct Route: Sendable, Equatable {
        public var method: String
        public var host: String
        public var path: String
        public var steps: [Step]

        public init(method: String = "GET", host: String, path: String, steps: [Step]) {
            self.method = method.uppercased()
            self.host = host.lowercased()
            self.path = path
            self.steps = steps
        }
    }

    public struct Record: Sendable, Equatable {
        public let method: String
        public let host: String
        public let path: String
        /// Lowercased and sorted; the values are never kept.
        public let headerNames: [String]
        public let matched: Bool
    }

    public struct ScenarioError: Error, Equatable, CustomStringConvertible {
        public let description: String
    }

    public static let failures: [String: URLError.Code] = [
        "networkConnectionLost": .networkConnectionLost,
        "notConnectedToInternet": .notConnectedToInternet,
        "timedOut": .timedOut,
        "cannotConnectToHost": .cannotConnectToHost,
        "cannotFindHost": .cannotFindHost
    ]

    private let routes: [Route]
    private let sleep: QuietRetry.Sleep
    private var cursors: [Int]
    private var log: [Record] = []

    public init(routes: [Route], sleep: @escaping QuietRetry.Sleep = QuietRetry.taskSleep) throws {
        for (index, route) in routes.enumerated() {
            guard let last = route.steps.last else {
                throw ScenarioError(description: "Route \(index + 1) (\(route.method) \(route.path)) has no steps.")
            }
            guard last.answers else {
                throw ScenarioError(description: "Route \(index + 1) (\(route.method) \(route.path)) must end with an "
                                    + "answer (status or fail), because its last step repeats.")
            }
        }
        self.routes = routes
        self.sleep = sleep
        cursors = Array(repeating: 0, count: routes.count)
    }

    /// Reads the scenario JSON described above.
    public init(json: Data, sleep: @escaping QuietRetry.Sleep = QuietRetry.taskSleep) throws {
        try self.init(routes: Self.routes(from: json), sleep: sleep)
    }

    public func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        guard let url = request.url, let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
            throw URLError(.badURL)
        }
        let method = (request.httpMethod ?? "GET").uppercased()
        let host = (parts.host ?? "").lowercased()
        let path = parts.percentEncodedPath.isEmpty ? "/" : parts.percentEncodedPath
        let index = routes.firstIndex { $0.method == method && $0.host == host && $0.path == path }
        log.append(Record(method: method, host: host, path: path,
                          headerNames: (request.allHTTPHeaderFields ?? [:]).keys.map { $0.lowercased() }.sorted(),
                          matched: index != nil))
        guard let index else {
            return try respond(Answer(status: 404, headers: ["Content-Type": "application/json"],
                                      body: Data(#"{"error":{"code":"NOT_FOUND","message":"No scripted route."}}"#.utf8)),
                               to: url)
        }
        while true {
            let steps = routes[index].steps
            let step = steps[min(cursors[index], steps.count - 1)]
            if cursors[index] < steps.count { cursors[index] += 1 }
            if step.delayMs > 0 { try await sleep(TimeInterval(step.delayMs) / 1000) }
            if let failure = step.failure { throw URLError(failure) }
            if let answer = step.answer { return try respond(answer, to: url) }
        }
    }

    /// Every request so far, in order.
    public func recorded() -> [Record] { log }

    private func respond(_ answer: Answer, to url: URL) throws -> (Data, HTTPURLResponse) {
        guard let response = HTTPURLResponse(url: url, statusCode: answer.status, httpVersion: "HTTP/1.1",
                                             headerFields: answer.headers) else { throw URLError(.badServerResponse) }
        return (answer.body, response)
    }

    static func routes(from json: Data) throws -> [Route] {
        guard let root = try? JSONSerialization.jsonObject(with: json) as? [String: Any],
              let rawRoutes = root["routes"] as? [Any] else {
            throw ScenarioError(description: #"A scenario is a JSON object with a "routes" array."#)
        }
        return try rawRoutes.enumerated().map { index, raw in
            let label = "Route \(index + 1)"
            guard let route = raw as? [String: Any], let host = route["host"] as? String, !host.isEmpty,
                  let path = route["path"] as? String, path.hasPrefix("/"),
                  let rawSteps = route["steps"] as? [Any] else {
                throw ScenarioError(description: "\(label) needs a host, a path starting with / and a steps array.")
            }
            var method = "GET"
            if let rawMethod = route["method"] {
                guard let value = rawMethod as? String, !value.isEmpty else {
                    throw ScenarioError(description: "\(label) has a method that is not a string.")
                }
                method = value
            }
            let steps = try rawSteps.enumerated().map { stepIndex, rawStep in
                try step(from: rawStep, label: "\(label), step \(stepIndex + 1)")
            }
            return Route(method: method, host: host, path: path, steps: steps)
        }
    }

    private static func step(from raw: Any, label: String) throws -> Step {
        guard let fields = raw as? [String: Any] else { throw ScenarioError(description: "\(label) is not an object.") }
        let known: Set<String> = ["delayMs", "status", "headers", "body", "text", "fail"]
        if let unknown = fields.keys.filter({ !known.contains($0) }).sorted().first {
            throw ScenarioError(description: "\(label) has an unknown field \(unknown).")
        }
        var delayMs = 0
        if let rawDelay = fields["delayMs"] {
            guard let value = rawDelay as? Int, (0...120_000).contains(value) else {
                throw ScenarioError(description: "\(label): delayMs must be a whole number from 0 to 120000.")
            }
            delayMs = value
        }
        if let rawFailure = fields["fail"] {
            guard fields["status"] == nil, let name = rawFailure as? String, let code = failures[name] else {
                throw ScenarioError(description: "\(label): fail must be one of "
                                    + failures.keys.sorted().joined(separator: ", ") + ", without a status.")
            }
            return .fail(code, delayMs: delayMs)
        }
        guard let rawStatus = fields["status"] else {
            guard fields["headers"] == nil, fields["body"] == nil, fields["text"] == nil else {
                throw ScenarioError(description: "\(label) has headers or a body but no status.")
            }
            guard delayMs > 0 else { throw ScenarioError(description: "\(label) needs a status, a fail or a delayMs.") }
            return .wait(ms: delayMs)
        }
        guard let status = rawStatus as? Int, (100...599).contains(status) else {
            throw ScenarioError(description: "\(label): status must be a whole number from 100 to 599.")
        }
        var headers: [String: String] = [:]
        if let rawHeaders = fields["headers"] {
            guard let values = rawHeaders as? [String: String] else {
                throw ScenarioError(description: "\(label): headers must map names to strings.")
            }
            headers = values
        }
        var body = Data()
        switch (fields["body"], fields["text"]) {
        case (nil, nil):
            break
        case (let json?, nil):
            guard json is [String: Any] || json is [Any] else {
                throw ScenarioError(description: "\(label): body must be a JSON object or array; use text for anything else.")
            }
            body = try JSONSerialization.data(withJSONObject: json)
            if !headers.keys.contains(where: { $0.caseInsensitiveCompare("Content-Type") == .orderedSame }) {
                headers["Content-Type"] = "application/json"
            }
        case (nil, let text?):
            guard let text = text as? String else { throw ScenarioError(description: "\(label): text must be a string.") }
            body = Data(text.utf8)
        default:
            throw ScenarioError(description: "\(label) has both body and text.")
        }
        return Step(delayMs: delayMs, answer: Answer(status: status, headers: headers, body: body), failure: nil)
    }
}
#endif
