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

    func testPagesThatWaitComeFirstAndAlwaysAsk() {
        let menu = StudioCameraMode.offered(room: 10, scansPages: true, waiting: 6)
        XCTAssertEqual(menu.map(\.title), ["Add the 6 pages you scanned", "Take a photo", "Scan pages"])
        XCTAssertEqual(StudioCameraMode.limit(for: menu, room: 10), "Up to 10 pages at a time.")
        XCTAssertEqual(StudioCameraMode.offered(room: 4, scansPages: true, waiting: 6).map(\.title),
                       ["Add 4 of the 6 pages you scanned", "Take a photo", "Scan pages"])
        XCTAssertEqual(StudioCameraMode.offered(room: 4, scansPages: true, waiting: 1).map(\.title),
                       ["Add the page you scanned", "Take a photo", "Scan pages"])

        let one = StudioCameraMode.offered(room: 1, scansPages: true, waiting: 2)
        XCTAssertEqual(one.map(\.title), ["Add 1 of the 2 pages you scanned", "Take a photo"],
                       "Room for one picture asks too, where the camera would open at once.")
        XCTAssertNil(StudioCameraMode.limit(for: one, room: 1))
        XCTAssertEqual(StudioCameraMode.offered(room: 10, scansPages: false, waiting: 2).map(\.title),
                       ["Add the 2 pages you scanned", "Take a photo"])
        XCTAssertEqual(StudioCameraMode.offered(room: 10, scansPages: true, waiting: 0), [.photo, .pages])
    }

    func testACameraThatIsOffIsExplainedOnlyForWhatNeedsIt() {
        let menu = StudioCameraMode.offered(room: 10, scansPages: true, waiting: 6)
        XCTAssertEqual(menu.first, .rest(adds: 6, of: 6), "The pages that wait stay on offer without the camera.")
        XCTAssertEqual(StudioCameraMode.cameraIsOff(for: menu).message,
                       "To take a photo or scan pages, turn on the camera in Settings.")
    }

    func testAScanThatFitsGoesInWhole() {
        for (scanned, room) in [(1, 10), (9, 10), (10, 10), (20, 20)] {
            let scan = StudioPageScan(scanned: scanned, room: room)
            XCTAssertEqual(scan.fits, scanned)
            XCTAssertTrue(scan.rest.isEmpty)
            XCTAssertNil(scan.notice(restIsKept: true))
            XCTAssertNil(scan.notice(restIsKept: false))
        }
        XCTAssertEqual(StudioPageScan(scanned: 0, room: 10).fits, 0)
        XCTAssertTrue(StudioPageScan(scanned: 0, room: 10).rest.isEmpty)
        XCTAssertNil(StudioPageScan(scanned: 0, room: 10).notice(restIsKept: true))
    }

    func testPagesThatAreKeptAreNamed() {
        let book = StudioPageScan(scanned: 16, room: 10)
        XCTAssertEqual(book.fits, 10)
        XCTAssertEqual(book.rest.map(StudioPageScan.name),
                       ["Page 11.jpg", "Page 12.jpg", "Page 13.jpg", "Page 14.jpg", "Page 15.jpg", "Page 16.jpg"])
        XCTAssertEqual(book.notice(restIsKept: true), StudioCameraNotice(
            title: "Up to 10 pages at a time",
            message: "Pages 11 to 16 are kept on this device for a day. Next time you add pages, choose them first."
        ))
        XCTAssertEqual(StudioPageScan(scanned: 11, room: 10).notice(restIsKept: true)?.message,
                       "Page 11 is kept on this device for a day. Next time you add pages, choose it first.")
        XCTAssertEqual(StudioPageScan(scanned: 3, room: 1).notice(restIsKept: true), StudioCameraNotice(
            title: "One page at a time",
            message: "Pages 2 and 3 are kept on this device for a day. Next time you add pages, choose them first."
        ))
    }

    func testPagesThatCouldNotBeKeptAreNamedToScanAgain() {
        XCTAssertEqual(StudioPageScan(scanned: 11, room: 10).notice(restIsKept: false), StudioCameraNotice(
            title: "Up to 10 pages at a time",
            message: "Page 11 is left out: scan it again when there’s more room."
        ))
        XCTAssertEqual(StudioPageScan(scanned: 12, room: 10).notice(restIsKept: false)?.message,
                       "Pages 11 and 12 are left out: scan them again when there’s more room.")
        XCTAssertEqual(StudioPageScan(scanned: 24, room: 6).notice(restIsKept: false)?.message,
                       "Pages 7 to 24 are left out: scan them again when there’s more room.")
        XCTAssertEqual(StudioPageScan(scanned: 3, room: 1).notice(restIsKept: false)?.title, "One page at a time")
    }

    func testAScanWithMoreThanTheDeviceKeepsSaysBoth() {
        let scan = StudioPageScan(scanned: 115, room: 10)
        XCTAssertEqual(scan.rest.count, StudioMediaLedger.most)
        XCTAssertEqual(scan.notice(restIsKept: true)?.message,
                       "Pages 11 to 110 are kept on this device for a day. Next time you add pages, choose them first. "
                           + "Pages 111 to 115 are left out: scan them again when there’s more room.")
    }

    func testAnEarlierScanGivesWayOnlyWhenAsked() {
        let many = StudioRestQuestion(earlier: 6, new: 2)
        XCTAssertEqual(many.message, "The 6 pages you scanned earlier are still kept on this device. "
            + "Keeping the new pages removes them.")
        XCTAssertEqual([many.keepsNew, many.keepsEarlier], ["Keep the new pages", "Keep the earlier pages"])
        let one = StudioRestQuestion(earlier: 1, new: 1)
        XCTAssertEqual(one.message, "The page you scanned earlier is still kept on this device. "
            + "Keeping the new page removes it.")
        XCTAssertEqual([one.keepsNew, one.keepsEarlier], ["Keep the new page", "Keep the earlier page"])
    }

    func testPagesAreNamedInTheirOrder() {
        XCTAssertEqual((0..<3).map(StudioPageScan.name), ["Page 1.jpg", "Page 2.jpg", "Page 3.jpg"])
    }
}
