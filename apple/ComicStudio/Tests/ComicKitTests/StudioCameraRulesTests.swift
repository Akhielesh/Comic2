import XCTest
@testable import ComicKit

/// The camera for the Studio: which ways it offers, and what becomes of a scan with more pages than there is room for.
final class StudioCameraRulesTests: XCTestCase {
    func testScanningIsOfferedOnlyWithRoomForMorePagesAndADocumentCamera() {
        XCTAssertEqual(StudioCameraMode.offered(room: 10, scansPages: true), [.photo, .pages])
        XCTAssertEqual(StudioCameraMode.offered(room: 2, scansPages: true), [.photo, .pages])
        XCTAssertEqual(StudioCameraMode.offered(room: 1, scansPages: true), [.photo], "One picture asks nothing.")
        XCTAssertEqual(StudioCameraMode.offered(room: 10, scansPages: false), [.photo])
        XCTAssertEqual([StudioCameraMode.photo, .pages].map(\.title), ["Take a photo", "Scan pages"])
        XCTAssertEqual(StudioCameraMode.limit(for: [.photo, .pages], room: 6), "Up to 6 pages at a time.")
        XCTAssertNil(StudioCameraMode.limit(for: [.photo], room: 1))
    }

    func testACameraThatIsOffIsExplainedForWhatWasOffered() {
        XCTAssertEqual(StudioCameraMode.cameraIsOff(for: [.photo]).message,
                       "To take a photo, turn on the camera in Settings.")
        XCTAssertEqual(StudioCameraMode.cameraIsOff(for: [.photo, .pages]).message,
                       "To take a photo or scan pages, turn on the camera in Settings.")
    }

    func testAScanThatFitsGoesInWhole() {
        for (scanned, room) in [(1, 10), (9, 10), (10, 10), (20, 20)] {
            let scan = StudioPageScan(scanned: scanned, room: room)
            XCTAssertEqual(scan.kept, scanned)
            XCTAssertNil(scan.leftOut)
        }
        XCTAssertEqual(StudioPageScan(scanned: 0, room: 10).kept, 0)
        XCTAssertNil(StudioPageScan(scanned: 0, room: 10).leftOut)
    }

    func testPagesWithoutRoomAreNamed() {
        let one = StudioPageScan(scanned: 11, room: 10)
        XCTAssertEqual(one.kept, 10)
        XCTAssertEqual(one.leftOut, StudioCameraNotice(
            title: "Up to 10 pages at a time",
            message: "Page 11 is left out: scan it again when there’s more room."
        ))
        XCTAssertEqual(StudioPageScan(scanned: 12, room: 10).leftOut?.message,
                       "Pages 11 and 12 are left out: scan them again when there’s more room.")
        XCTAssertEqual(StudioPageScan(scanned: 24, room: 6).leftOut?.message,
                       "Pages 7 to 24 are left out: scan them again when there’s more room.")
        XCTAssertEqual(StudioPageScan(scanned: 3, room: 1).leftOut, StudioCameraNotice(
            title: "One page at a time",
            message: "Pages 2 and 3 are left out: scan them again when there’s more room."
        ))
    }

    func testPagesAreNamedInTheirOrder() {
        XCTAssertEqual((0..<3).map(StudioPageScan.name), ["Page 1.jpg", "Page 2.jpg", "Page 3.jpg"])
    }
}
