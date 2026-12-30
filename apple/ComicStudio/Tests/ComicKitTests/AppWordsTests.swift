import Foundation
import XCTest
@testable import ComicKit

/// The app's version line, and words that tell a person where a setting is and what is safe.
final class AppWordsTests: XCTestCase {
    func testTheVersionLine() {
        let known = AppVersion(["CFBundleShortVersionString": "1.2", "CFBundleVersion": "345"])
        XCTAssertEqual(known.line, "DreamStream Comic Studio 1.2 (345)")
        XCTAssertEqual(known.spokenLine, "DreamStream Comic Studio, version 1.2, build 345")
        XCTAssertEqual(known.numbers, "1.2 (345)", "what a support email carries")
        XCTAssertEqual(AppVersion(["CFBundleShortVersionString": "1.2"]).line, "DreamStream Comic Studio 1.2")
        XCTAssertEqual(AppVersion(version: "", build: "345").line, "DreamStream Comic Studio (345)")
        XCTAssertEqual(AppVersion(nil).line, "DreamStream Comic Studio", "never a made-up number")
        XCTAssertEqual(AppVersion(nil).numbers, "?")
    }

    func testTheWayToASettingIsWrittenInOneForm() {
        XCTAssertEqual(OfflineWords.Notice.needsWiFi.message(device: "iPhone"),
                       "Comics download on Wi-Fi only. You can change that in Account › Downloads.")
        XCTAssertEqual(SignInProblem.accountUnavailable.message,
                       "This account can’t sign in right now. Write to us from Account › Help.")
    }

    func testComicsOnTheDeviceThatDidNotOpenAreStillThere() {
        XCTAssertEqual(ShelfTrouble.unreadable(1).message(device: "iPhone"),
                       "Couldn’t open 1 comic saved on this iPhone. It hasn’t been removed.")
        XCTAssertEqual(ShelfTrouble.unreadable(2).message(device: "iPad"),
                       "Couldn’t open 2 comics saved on this iPad. They haven’t been removed.")
        XCTAssertEqual(ShelfTrouble.closed.message(device: "Mac"),
                       "Couldn’t open the comics saved on this Mac. Close DreamStream and open it again.")
    }

    func testAReportThatDidNotGoBlamesNobody() {
        XCTAssertEqual(ReportProblem.notSent.message, "That didn’t send. Try again.")
    }
}
