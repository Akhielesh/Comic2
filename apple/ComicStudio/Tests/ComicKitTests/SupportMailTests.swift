import Foundation
import XCTest
@testable import ComicKit

/// The emails Help starts.
final class SupportMailTests: XCTestCase {
    func testContactUsIsOnlyTheAddress() {
        XCTAssertEqual(SupportMail.contact.absoluteString, "mailto:support@dreamstreamstudio.ai")
    }

    func testAProblemSaysWhichBuildAndSystem() throws {
        let url = SupportMail.problem(appVersion: "1.4 (27)", system: "iOS 18.5")
        XCTAssertTrue(url.absoluteString.hasPrefix("mailto:support@dreamstreamstudio.ai?subject=A%20problem"),
                      url.absoluteString)
        let items = try XCTUnwrap(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems)
        XCTAssertEqual(items.map(\.name), ["subject", "body"])
        XCTAssertEqual(items.last?.value, "\r\n\r\nDreamStream 1.4 (27)\r\niOS 18.5")
    }
}
