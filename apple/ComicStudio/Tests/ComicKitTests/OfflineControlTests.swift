import Foundation
import XCTest
@testable import ComicKit

/// The control that keeps a comic offline, in each of its states: what it says, and what a tap does.
final class OfflineControlTests: XCTestCase {
    private func face(_ state: OfflineState, bytes: Int = 71_000, isChecking: Bool = false, isOffline: Bool = false,
                      isOutOfRoom: Bool = false) -> OfflineControlFace {
        OfflineControlFace(state, bytes: bytes, isChecking: isChecking, isOffline: isOffline, isOutOfRoom: isOutOfRoom,
                           device: "iPhone")
    }

    func testNothingIsDownloadedBeforeTheSizeIsKnown() {
        let keep = face(.notKept)
        XCTAssertEqual(keep.title, "Keep offline")
        XCTAssertEqual(keep.tap, .keep)
        XCTAssertTrue(keep.isEnabled)
        XCTAssertEqual(keep.hint, "Shows the size before anything downloads.")
        let checking = face(.notKept, isChecking: true)
        XCTAssertEqual(checking.title, "Checking…")
        XCTAssertEqual(checking.label, "Checking the size…")
        XCTAssertFalse(checking.isEnabled)
        XCTAssertFalse(face(.notKept, isOffline: true).isEnabled, "Without a connection there is nothing to download.")
    }

    func testADownloadShowsHowFarItIsAndStops() {
        let running = face(.downloading(done: 8, of: 20, .allowed))
        XCTAssertEqual(running.title, "Stop · 40%")
        XCTAssertEqual(running.symbol, .progress(0.4))
        XCTAssertEqual(running.tap, .stop)
        XCTAssertEqual(running.label, "Stop downloading")
        XCTAssertEqual(running.value, "40%")
        XCTAssertEqual(face(.downloading(done: 0, of: 0, .allowed)).symbol, .progress(0))
        for permission in [OfflinePermission.needsWiFi, .needsConnection] {
            guard case .menu(_, let items) = face(.downloading(done: 8, of: 20, permission)).tap else {
                return XCTFail("One that waits says what for, and can still be stopped.")
            }
            XCTAssertEqual(items, [.stop])
        }
    }

    func testAKeptComicIsNeverRemovedByOneTap() {
        let kept = face(.kept)
        XCTAssertEqual(kept.title, "Kept offline")
        XCTAssertEqual(kept.value, "71 KB")
        XCTAssertEqual(kept.tap, .menu(heading: "71 KB on this iPhone", [.remove]))
        XCTAssertEqual(face(.kept, isOffline: true), kept)
        XCTAssertEqual(face(.unfinished).tap, .menu(heading: "Part of it hasn’t downloaded.", [.finish, .remove]))
        XCTAssertEqual(face(.unfinished, isOutOfRoom: true).tap,
                       .menu(heading: "There isn’t enough room on this iPhone.", [.finish, .remove]))
        XCTAssertEqual([OfflineControlFace.Item.finish, .stop, .remove].map(\.title),
                       ["Finish downloading", "Stop downloading", "Remove download"])
    }

    func testACopyKnowsWhichPagesItHolds() throws {
        var shelf = OfflineShelf()
        let slug = OfflineFixture.slugs[0]
        _ = shelf.take(OfflineFixture.snapshot(pages: 3), now: Date(timeIntervalSince1970: 1_000))
        func page(_ url: URL) throws -> LookInside.Page {
            try XCTUnwrap(LookInside.Page(number: 1, picture: url, isWithheld: false, needsWebRenderer: false))
        }
        let here = OfflineFixture.url("page-1.webp")
        shelf.stored(try XCTUnwrap(OfflineFile.name(of: here)), bytes: 10, of: slug)
        let copy = try XCTUnwrap(shelf[slug])
        XCTAssertTrue(copy.holds(try page(here)))
        XCTAssertFalse(copy.holds(try page(OfflineFixture.url("page-2.webp"))))
        XCTAssertFalse(copy.holds(try page(XCTUnwrap(URL(string: "https://example.com/page-1.webp")))))
    }
}
