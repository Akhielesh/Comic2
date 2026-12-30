#if DEBUG
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import ComicKit

private final class WaitLog: @unchecked Sendable {
    private let lock = NSLock()
    private var values: [TimeInterval] = []

    var waits: [TimeInterval] {
        lock.lock(); defer { lock.unlock() }
        return values
    }

    var sleep: QuietRetry.Sleep {
        { [self] seconds in record(seconds) }
    }

    private func record(_ seconds: TimeInterval) {
        lock.lock(); defer { lock.unlock() }
        values.append(seconds)
    }
}

final class ScriptedTransportTests: XCTestCase {
    private func request(_ method: String, _ url: String, headers: [String: String] = [:]) throws -> URLRequest {
        var request = URLRequest(url: try XCTUnwrap(URL(string: url)))
        request.httpMethod = method
        for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
        return request
    }

    private func fixture() throws -> Data {
        try Data(contentsOf: XCTUnwrap(Bundle.module.url(forResource: "scripted-scenario", withExtension: "json")))
    }

    func testStepsRunInOrderAndTheLastOneRepeats() async throws {
        let log = WaitLog()
        let transport = try ScriptedTransport(json: fixture(), sleep: log.sleep)
        let thing = try request("GET", "https://example.com/api/thing?ignored=1")

        let (body, first) = try await transport.send(thing)
        XCTAssertEqual(first.statusCode, 503)
        XCTAssertEqual(first.url, thing.url)
        XCTAssertEqual(first.mimeType, "application/json")
        let failure = APIFailure(response: first, body: body)
        XCTAssertEqual(failure.code, "UNAVAILABLE")
        XCTAssertEqual(failure.retryAfter, 1)
        XCTAssertEqual(log.waits, [0.25])

        do {
            _ = try await transport.send(thing)
            XCTFail("The third step drops the connection.")
        } catch {
            XCTAssertEqual((error as? URLError)?.code, .networkConnectionLost)
        }
        for _ in 0..<3 {
            let (data, answer) = try await transport.send(thing)
            XCTAssertEqual(answer.statusCode, 200)
            XCTAssertEqual(try JSONSerialization.jsonObject(with: data) as? [String: Bool], ["ok": true])
        }
        XCTAssertEqual(log.waits, [0.25], "the delay step runs once; later requests start at the next step")
    }

    func testAnAnswerWithUntilRepeatsUntilThatRequestComes() async throws {
        let transport = try ScriptedTransport(json: Data(#"""
        {"routes": [{"method": "POST", "host": "example.com", "path": "/state", "steps": [
            {"status": 200, "text": "off", "until": "\"on\""}, {"status": 200, "text": "on", "until": "\"off\""},
            {"status": 200, "text": "off again"}]}]}
        """#.utf8), sleep: WaitLog().sleep)
        var answers: [String] = []
        for ask in ["get", "get", "on", "get", "get", "off", "get", "on"] {
            var asked = try request("POST", "https://example.com/state")
            asked.httpBody = Data(#"{"do":"\#(ask)"}"#.utf8)
            answers.append(String(decoding: try await transport.send(asked).0, as: UTF8.self))
        }
        XCTAssertEqual(answers, ["off", "off", "on", "on", "on", "off again", "off again", "off again"])

        for step in [#"{"status": 200, "until": ""}"#, #"{"status": 200, "until": 1}"#, #"{"delayMs": 5, "until": "on"}"#] {
            XCTAssertThrowsError(try ScriptedTransport(json: Data(
                #"{"routes": [{"host": "example.com", "path": "/", "steps": [\#(step), {"status": 200}]}]}"#.utf8)), step)
        }
        XCTAssertThrowsError(try ScriptedTransport(json: Data(
            #"{"routes": [{"host": "example.com", "path": "/", "steps": [{"status": 200, "until": "on"}]}]}"#.utf8)))
    }

    func testMatchingIgnoresHostCaseAndQueryButNotMethodOrPath() async throws {
        let transport = try ScriptedTransport(json: fixture(), sleep: WaitLog().sleep)
        let (text, accepted) = try await transport.send(request("POST", "https://EXAMPLE.com/api/report"))
        XCTAssertEqual(accepted.statusCode, 202)
        XCTAssertEqual(String(decoding: text, as: UTF8.self), "accepted")
        XCTAssertEqual(accepted.mimeType, "text/plain")

        for (method, url) in [("GET", "https://example.com/api/report"), ("POST", "https://example.com/api/thing"),
                              ("GET", "https://example.com/api/thing/"), ("GET", "https://other.example/api/thing")] {
            let (body, missing) = try await transport.send(request(method, url))
            XCTAssertEqual(missing.statusCode, 404, "\(method) \(url)")
            XCTAssertEqual(APIFailure(response: missing, body: body).code, "NOT_FOUND")
        }
    }

    /// Two readers of one table: each has its own answers, whichever asks first.
    func testARouteWithAQueryIsOnlyForRequestsThatHaveIt() async throws {
        let json = #"""
        {"routes": [{"host": "example.com", "path": "/table", "query": "user_id=eq.7:a",
                     "steps": [{"status": 200, "text": "mine"}, {"status": 200, "text": "mine again"}]},
                    {"host": "example.com", "path": "/table", "steps": [{"status": 200, "text": "everybody's"}]}]}
        """#
        let transport = try ScriptedTransport(json: Data(json.utf8), sleep: WaitLog().sleep)
        for (query, expected) in [("", "everybody's"), ("?is_public=eq.true", "everybody's"),
                                  ("?select=id&user_id=eq.7%3Aa&limit=2", "mine"), ("?user_id=eq.8", "everybody's"),
                                  ("?user_id=eq.7:a", "mine again")] {
            let (body, _) = try await transport.send(request("GET", "https://example.com/table" + query))
            XCTAssertEqual(String(decoding: body, as: UTF8.self), expected, query)
        }
    }

    func testTheRecordKeepsHeaderNamesButNeverValues() async throws {
        let transport = try ScriptedTransport(routes: [
            .init(host: "dreamstreamstudio.ai", path: "/api/me", steps: [.respond(200, json: "{}")])
        ], sleep: WaitLog().sleep)
        _ = try await transport.send(request("GET", "https://dreamstreamstudio.ai/api/me",
                                             headers: ["Authorization": "Bearer secret-access-token",
                                                       "X-Captcha": "secret-captcha"]))
        _ = try await transport.send(request("DELETE", "https://dreamstreamstudio.ai/api/me"))
        let records = await transport.recorded()
        XCTAssertEqual(records.count, 2)
        XCTAssertEqual(records[0].method, "GET")
        XCTAssertEqual(records[0].host, "dreamstreamstudio.ai")
        XCTAssertEqual(records[0].path, "/api/me")
        XCTAssertEqual(records[0].headerNames, ["authorization", "x-captcha"])
        XCTAssertTrue(records[0].matched)
        XCTAssertFalse(records[1].matched)
        XCTAssertFalse(String(describing: records).contains("secret"))
    }

    func testWithQuietRetryASafeReadRecoversAndAOnceWriteIsSentOnce() async throws {
        let routes: [ScriptedTransport.Route] = [
            .init(host: "dreamstreamstudio.ai", path: "/api/caps", steps: [
                .respond(503, json: #"{"error":{"code":"UNAVAILABLE"}}"#, headers: ["Retry-After": "3"]),
                .fail(.networkConnectionLost),
                .respond(200, json: #"{"ok":true}"#)
            ]),
            .init(method: "POST", host: "dreamstreamstudio.ai", path: "/api/auth/apple/native", steps: [
                .fail(.timedOut)
            ])
        ]
        let transport = try ScriptedTransport(routes: routes, sleep: WaitLog().sleep)
        let retryWaits = WaitLog()

        func send(_ request: URLRequest) async throws -> Int {
            let (data, response) = try await transport.send(request)
            guard (200...299).contains(response.statusCode) else { throw APIFailure(response: response, body: data) }
            return response.statusCode
        }

        let caps = try request("GET", "https://dreamstreamstudio.ai/api/caps")
        let status = try await QuietRetry.run(policy: .forMethod(caps.httpMethod), sleep: retryWaits.sleep) {
            try await send(caps)
        }
        XCTAssertEqual(status, 200)
        XCTAssertEqual(retryWaits.waits, [3, 2])

        let exchange = try request("POST", "https://dreamstreamstudio.ai/api/auth/apple/native")
        do {
            _ = try await QuietRetry.run(policy: .once, sleep: retryWaits.sleep) { try await send(exchange) }
            XCTFail("The dropped exchange must surface once.")
        } catch {
            XCTAssertEqual((error as? URLError)?.code, .timedOut)
        }
        let paths = await transport.recorded().map(\.path)
        XCTAssertEqual(paths.filter { $0 == "/api/caps" }.count, 3)
        XCTAssertEqual(paths.filter { $0 == "/api/auth/apple/native" }.count, 1)
    }

    func testMalformedScenariosAreRefusedWithAReason() {
        let cases: [(String, String)] = [
            ("[]", "routes"),
            (#"{"routes":{}}"#, "routes"),
            (#"{"routes":[{"host":"a","path":"b","steps":[]}]}"#, "path starting with /"),
            (#"{"routes":[{"host":"a","path":"/b","steps":[]}]}"#, "no steps"),
            (#"{"routes":[{"host":"a","path":"/b","steps":[{"delayMs":5}]}]}"#, "must end with an answer"),
            (#"{"routes":[{"host":"a","path":"/b","steps":[{"status":200,"colour":"red"}]}]}"#, "unknown field colour"),
            (#"{"routes":[{"host":"a","path":"/b","steps":[{"fail":"explode"}]}]}"#, "fail must be one of"),
            (#"{"routes":[{"host":"a","path":"/b","steps":[{"fail":"timedOut","status":200}]}]}"#, "without a status"),
            (#"{"routes":[{"host":"a","path":"/b","steps":[{"status":99}]}]}"#, "status must be"),
            (#"{"routes":[{"host":"a","path":"/b","steps":[{"status":200,"body":"text"}]}]}"#, "use text"),
            (#"{"routes":[{"host":"a","path":"/b","steps":[{"status":200,"body":{},"text":"x"}]}]}"#, "both body and text"),
            (#"{"routes":[{"host":"a","path":"/b","steps":[{"status":200,"base64":"no file"}]}]}"#, "in Base64"),
            (#"{"routes":[{"host":"a","path":"/b","steps":[{"status":200,"base64":"AAEC","text":"x"}]}]}"#, "without another body"),
            (#"{"routes":[{"host":"a","path":"/b","steps":[{"base64":"AAEC"}]}]}"#, "no status"),
            (#"{"routes":[{"host":"a","path":"/b","steps":[{"delayMs":-1,"status":200}]}]}"#, "delayMs must be"),
            (#"{"routes":[{"host":"a","path":"/b","steps":[{"headers":{"A":"b"}}]}]}"#, "no status"),
            (#"{"routes":[{"method":7,"host":"a","path":"/b","steps":[{"status":200}]}]}"#, "method"),
            (#"{"routes":[{"host":"a","path":"/b","query":"","steps":[{"status":200}]}]}"#, "query must be"),
            (#"{"routes":[{"host":"a","path":"/b","steps":[{"status":200,"headers":{"A":1}}]}]}"#, "headers must map"),
            (#"{"routes":[{"host":"a","path":"/b","steps":[{"pieces":[{"text":"x"}]}]}]}"#, "no status"),
            (#"{"routes":[{"host":"a","path":"/b","steps":[{"status":200,"pieces":[]}]}]}"#, "list of objects"),
            (#"{"routes":[{"host":"a","path":"/b","steps":[{"status":200,"pieces":[{"text":"x"}],"text":"x"}]}]}"#, "both pieces"),
            (#"{"routes":[{"host":"a","path":"/b","steps":[{"status":200,"pieces":[{"afterMs":-1,"text":"x"}]}]}]}"#, "afterMs"),
            (#"{"routes":[{"host":"a","path":"/b","steps":[{"status":200,"pieces":[{"text":"x"}],"ending":"soon"}]}]}"#, "ending must be"),
            (#"{"routes":[{"host":"a","path":"/b","steps":[{"status":200,"ending":"cut"}]}]}"#, "no pieces")
        ]
        for (json, reason) in cases {
            XCTAssertThrowsError(try ScriptedTransport(json: Data(json.utf8)), json) { error in
                let text = String(describing: error)
                XCTAssertTrue(text.contains(reason), "\(json): \(text)")
            }
        }
    }

    func testAPicturesSmallerCopyIsAnsweredAsItsLargerOneUnlessItHasItsOwnRoute() async throws {
        let transport = try ScriptedTransport(json: Data(#"""
        {"routes": [{"host": "a.example", "path": "/one-w1080.webp", "steps": [{"status": 200, "base64": "AAEC"}]},
                    {"host": "a.example", "path": "/two-w1080.webp", "steps": [{"status": 200, "base64": "AAEC"}]},
                    {"host": "a.example", "path": "/two-w480.webp", "steps": [{"status": 404}]}]}
        """#.utf8))
        func answer(_ name: String) async throws -> (Data, Int) {
            let (data, response) = try await transport.send(request("GET", "https://a.example/\(name)"))
            return (data, response.statusCode)
        }
        for name in ["one-w1080.webp", "one-w480.webp", "two-w1080.webp"] {
            let (data, status) = try await answer(name)
            XCTAssertEqual(status, 200, name)
            XCTAssertEqual(data, Data([0, 1, 2]), name)
        }
        for name in ["two-w480.webp", "one.webp", "three-w480.webp"] {
            let (_, status) = try await answer(name)
            XCTAssertEqual(status, 404, name)
        }
    }

    func testAnAnswerInPieces() async throws {
        let json = #"{"routes":[{"host":"a.example","path":"/s","steps":[{"status":200,"pieces":"#
            + #"[{"text":"one "},{"afterMs":500,"text":"two"}]},"#
            + #"{"status":200,"pieces":[{"text":"one"}],"ending":"cut"},{"status":404,"text":"no"}]}]}"#
        let log = WaitLog()
        let transport = try ScriptedTransport(json: Data(json.utf8), sleep: log.sleep)
        let asked = try request("GET", "https://a.example/s")
        let stream = try await transport.open(asked)
        XCTAssertEqual(stream.response.mimeType, "text/event-stream")
        var pieces: [String] = []
        for try await piece in stream.pieces { pieces.append(String(decoding: piece, as: UTF8.self)) }
        XCTAssertEqual(pieces, ["one ", "two"])
        XCTAssertEqual(log.waits, [0.5])

        let cut = try await transport.open(asked)
        pieces = []
        do {
            for try await piece in cut.pieces { pieces.append(String(decoding: piece, as: UTF8.self)) }
            XCTFail("The connection drops after the first piece.")
        } catch {
            XCTAssertEqual((error as? URLError)?.code, .networkConnectionLost)
        }
        XCTAssertEqual(pieces, ["one"])

        let missing = try await transport.open(asked)
        XCTAssertEqual(missing.response.statusCode, 404)
        let whole = try ScriptedTransport(json: Data(json.utf8), sleep: log.sleep)
        let (body, _) = try await whole.send(asked)
        XCTAssertEqual(String(decoding: body, as: UTF8.self), "one two", "Asked for whole, the pieces are joined.")
    }

    func testAJSONBodyDefaultsItsContentTypeUnlessAHeaderGivesOne() async throws {
        let json = #"{"routes":[{"host":"a.example","path":"/x","steps":[{"status":200,"body":[1,2]}]},"#
            + #"{"host":"a.example","path":"/y","steps":[{"status":200,"body":[],"headers":{"content-type":"text/csv"}}]}]}"#
        let transport = try ScriptedTransport(json: Data(json.utf8))
        let (body, x) = try await transport.send(request("GET", "https://a.example/x"))
        XCTAssertEqual(x.mimeType, "application/json")
        XCTAssertEqual(try JSONSerialization.jsonObject(with: body) as? [Int], [1, 2])
        let (_, y) = try await transport.send(request("GET", "https://a.example/y"))
        XCTAssertEqual(APIFailure.header("Content-Type", in: y), "text/csv")
        XCTAssertEqual(y.allHeaderFields.count, 1, "no second Content-Type is added")
    }
}
#endif
