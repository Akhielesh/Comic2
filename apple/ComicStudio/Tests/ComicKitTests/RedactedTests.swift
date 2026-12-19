import Foundation
import XCTest
@testable import ComicKit

final class RedactedTests: XCTestCase {
    private struct Exchange: Codable, Equatable {
        let grant: Redacted<String>
        let attempt: Int
    }

    func testEveryWayOfPrintingShowsRedacted() {
        let secret = Redacted("grant-0123456789abcdef")
        XCTAssertEqual(secret.description, "<redacted>")
        XCTAssertEqual(String(describing: secret), "<redacted>")
        XCTAssertEqual(String(reflecting: secret), "<redacted>")
        XCTAssertEqual("\(secret)", "<redacted>")
        var dumped = ""
        dump(secret, to: &dumped)
        XCTAssertFalse(dumped.contains("0123456789"), dumped)
        XCTAssertTrue(Mirror(reflecting: secret).children.isEmpty)
        XCTAssertEqual(secret.value, "grant-0123456789abcdef")
    }

    func testAValueHoldingASecretPrintsItRedacted() {
        let exchange = Exchange(grant: Redacted("grant-0123456789abcdef"), attempt: 2)
        for text in [String(describing: exchange), String(reflecting: exchange), "\(exchange)", "\([exchange])"] {
            XCTAssertFalse(text.contains("0123456789"), text)
            XCTAssertTrue(text.contains("<redacted>"), text)
        }
        var dumped = ""
        dump(exchange, to: &dumped)
        XCTAssertFalse(dumped.contains("0123456789"), dumped)
    }

    func testEncodingPassesTheValueThroughForStorage() throws {
        let exchange = Exchange(grant: Redacted("g"), attempt: 1)
        let data = try JSONEncoder().encode(exchange)
        let fields = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        XCTAssertEqual(fields["grant"] as? String, "g")
        XCTAssertEqual(fields["attempt"] as? Int, 1)
        XCTAssertEqual(try JSONDecoder().decode(Exchange.self, from: data), exchange)
        XCTAssertEqual(Redacted(1), Redacted(1))
        XCTAssertNotEqual(Redacted("a"), Redacted("b"))
    }
}
