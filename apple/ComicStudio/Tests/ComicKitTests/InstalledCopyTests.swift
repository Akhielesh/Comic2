import Foundation
import XCTest
@testable import ComicKit

final class InstalledCopyTests: XCTestCase {
    private let utc = TimeZone(identifier: "UTC")!
    /// Friday, January 8, 2027, 09:41 UTC.
    private let end = Date(timeIntervalSince1970: 1_799_401_260)

    /// An invented permission: a property list between the bytes of a signature.
    private func permission(_ list: String) -> Data {
        Data([0x30, 0x82, 0x2A, 0x06, 0x00, 0xFF]) + Data(#"<?xml version="1.0" encoding="UTF-8"?>"#.utf8)
            + Data(list.utf8) + Data([0xA0, 0x82, 0x00, 0x3C, 0x70, 0xFF])
    }

    private func list(_ entries: String) -> String {
        #"<plist version="1.0"><dict>\#(entries)</dict></plist>"#
    }

    func testTheDateIsReadFromBetweenTheBytes() {
        let copy = InstalledCopy(permission: permission(list("""
        <key>Name</key><string>Mira’s iPhone</string><key>ExpirationDate</key><date>2027-01-08T09:41:00Z</date>
        """)))
        XCTAssertEqual(copy, InstalledCopy(opensUntil: end))
    }

    func testAPermissionWithoutADateSaysNothing() {
        let noDate = list("<key>Name</key><string>Mira</string>")
        let words = list("<key>ExpirationDate</key><string>Friday</string>")
        let broken = "<plist><dict><key>ExpirationDate</plist>"
        for bytes in [permission(noDate), permission(words), permission(broken), permission("<plist version=\"1.0\">"),
                      permission("</plist><plist>"), permission(""), Data()] {
            XCTAssertNil(InstalledCopy(permission: bytes), String(decoding: bytes, as: UTF8.self))
        }
        XCTAssertNil(InstalledCopy.current, "only the installer’s own builds look")
    }

    func testWhatAccountSays() {
        let copy = InstalledCopy(opensUntil: end)
        XCTAssertEqual(copy.line(at: end, timeZone: utc), "Opens until Friday, January 8.")
        XCTAssertEqual(copy.line(at: end, timeZone: TimeZone(secondsFromGMT: -10 * 3600)!),
                       "Opens until Thursday, January 7.", "the day where the person is")
    }

    func testTheLibrarySaysSoInTheLastTwoDays() {
        let copy = InstalledCopy(opensUntil: end)
        func words(hoursBefore hours: Double) -> String? {
            copy.notice(at: end.addingTimeInterval(-hours * 3600), timeZone: utc)
        }
        XCTAssertNil(words(hoursBefore: 5 * 24))
        XCTAssertNil(words(hoursBefore: 48.1))
        for hours in [48.0, 47, 0] {
            XCTAssertEqual(words(hoursBefore: hours), "This copy opens until Friday. Install it again from your Mac.")
        }
    }

    func testACopyStillOpenAfterItsLastDayPromisesNoDay() {
        let copy = InstalledCopy(opensUntil: end)
        for days in [0.01, 1, 6, 30] {
            let now = end.addingTimeInterval(days * 24 * 3600)
            XCTAssertEqual(copy.notice(at: now, timeZone: utc),
                           "This copy won’t open again once it’s closed. Install it again from your Mac.")
            XCTAssertEqual(copy.line(at: now, timeZone: utc), "Won’t open again once it’s closed.")
        }
    }
}
