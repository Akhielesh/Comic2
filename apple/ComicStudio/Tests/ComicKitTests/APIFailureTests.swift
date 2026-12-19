import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import ComicKit

final class APIFailureTests: XCTestCase {
    private func failure(_ status: Int, _ body: String, retryAfter: String? = nil) -> APIFailure {
        APIFailure(status: status, body: Data(body.utf8), retryAfterHeader: retryAfter)
    }

    func testTheThreeErrorShapesReadTheSame() {
        let nested = failure(429, #"{"error":{"message":"Slow down.","code":"RATE_LIMITED"}}"#, retryAfter: "60")
        XCTAssertEqual(nested, APIFailure(status: 429, code: "RATE_LIMITED", message: "Slow down.", retryAfter: 60))

        let signIn = failure(409, #"{"code":"email-conflict","message":"That address already has an account."}"#)
        XCTAssertEqual(signIn.code, "email-conflict")
        XCTAssertEqual(signIn.message, "That address already has an account.")

        let handoff = failure(400, #"{"ok":false,"code":"invalid_path","message":"That page can't open here."}"#)
        XCTAssertEqual(handoff.code, "invalid_path")
        XCTAssertEqual(handoff.message, "That page can't open here.")

        let messageOnly = failure(401, #"{"error":{"message":"Missing Authorization header"}}"#)
        XCTAssertNil(messageOnly.code)
        XCTAssertEqual(messageOnly.message, "Missing Authorization header")

        let flatMessageOnly = failure(503, #"{"message":"Apple is unavailable."}"#)
        XCTAssertNil(flatMessageOnly.code)
        XCTAssertEqual(flatMessageOnly.message, "Apple is unavailable.")
    }

    func testBodiesInNoKnownShapeKeepOnlyTheStatus() {
        for body in ["", "<html>Bad gateway</html>", "[]", "null", #"{"error":"plain"}"#, #"{"error":{"code":5}}"#,
                     #"{"other":true}"#] {
            let answer = failure(502, body)
            XCTAssertEqual(answer.status, 502, body)
            XCTAssertNil(answer.code, body)
            XCTAssertNil(answer.message, body)
        }
    }

    func testRetryAfterIsWholeSecondsOnly() {
        XCTAssertEqual(APIFailure.retryAfterSeconds("5"), 5)
        XCTAssertEqual(APIFailure.retryAfterSeconds(" 60 "), 60)
        XCTAssertEqual(APIFailure.retryAfterSeconds("0"), 0)
        XCTAssertEqual(APIFailure.retryAfterSeconds("000120"), 120)
        for bad in [nil, "", " ", "-1", "1.5", "5s", "Wed, 21 Oct 2015 07:28:00 GMT", "9999999", "+3", "٣"] {
            XCTAssertNil(APIFailure.retryAfterSeconds(bad), String(describing: bad))
        }
    }

    func testTheResponseHeaderIsFoundInAnyCase() throws {
        let url = try XCTUnwrap(URL(string: "https://dreamstreamstudio.ai/api/comic/public/discover"))
        for name in ["Retry-After", "retry-after", "RETRY-AFTER"] {
            let response = try XCTUnwrap(HTTPURLResponse(url: url, statusCode: 503, httpVersion: "HTTP/1.1",
                                                         headerFields: [name: "5", "Content-Type": "application/json"]))
            let answer = APIFailure(response: response, body: Data(#"{"error":{"code":"UNAVAILABLE"}}"#.utf8))
            XCTAssertEqual(answer.retryAfter, 5, name)
            XCTAssertEqual(answer.code, "UNAVAILABLE")
            XCTAssertEqual(answer.outcome, .transient(retryAfter: 5))
        }
    }

    func testTheDescriptionNamesStatusAndCodeButNeverTheMessage() {
        let answer = APIFailure(status: 422, code: "invalid-profile", message: "Choose another username than alex.")
        XCTAssertEqual(String(describing: answer), "APIFailure(status: 422, code: invalid-profile)")
        XCTAssertFalse("\(answer)".contains("alex"))
    }
}
