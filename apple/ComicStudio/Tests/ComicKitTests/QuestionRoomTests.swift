import Foundation
import XCTest
@testable import ComicKit

/// When a screen may show the alert that something asked for on it leads to a moment later.
final class QuestionRoomTests: XCTestCase {
    private let reader = UUID()
    private let report = UUID()
    private let now = Date(timeIntervalSince1970: 1_790_000_000)

    func testALayerThatCameUpSinceTheTapCoversTheScreen() {
        var room = QuestionRoom()
        room.asked(under: nil)
        XCTAssertFalse(room.isCovered(under: nil))
        XCTAssertTrue(room.isCovered(under: report), "Account over the Library")
        XCTAssertFalse(room.isCovered(under: nil), "It has closed again.")
    }

    /// The reader is a layer itself: that one does not cover it, a report over it does.
    func testTheLayerTheScreenIsInDoesNotCoverIt() {
        var room = QuestionRoom()
        room.asked(under: reader)
        XCTAssertFalse(room.isCovered(under: reader))
        XCTAssertTrue(room.isCovered(under: report))
        XCTAssertTrue(room.isCovered(under: nil), "Its own layer is on its way out.")
    }

    /// A screen that nobody asked anything on yet can say what another one could not.
    func testAScreenKnowsItsLayerBeforeAnybodyAsks() {
        var room = QuestionRoom()
        XCTAssertTrue(room.isCovered(under: reader))
        room.stands(in: reader)
        XCTAssertFalse(room.isCovered(under: reader))
        XCTAssertTrue(room.isCovered(under: report))
    }

    func testASheetOfItsOwnAndAnotherScreenCoverIt() {
        var room = QuestionRoom()
        room.asked(under: reader)
        room.showsModal = true
        XCTAssertTrue(room.isCovered(under: reader))
        room.showsModal = false
        room.isOnScreen = false
        XCTAssertTrue(room.isCovered(under: reader))
        room.asked(under: reader)
        XCTAssertFalse(room.isCovered(under: reader), "Whoever asks sees the screen.")
    }

    func testWhatIsLeavingGetsTheTimeToGo() {
        var room = QuestionRoom()
        XCTAssertEqual(room.pause(now: now), 0, "Nothing was over it.")
        room.moved(now: now)
        XCTAssertEqual(room.pause(now: now), QuestionRoom.leaving)
        XCTAssertEqual(room.pause(now: now.addingTimeInterval(0.5)), QuestionRoom.leaving - 0.5, accuracy: 0.001)
        XCTAssertEqual(room.pause(now: now.addingTimeInterval(QuestionRoom.leaving)), 0)
        XCTAssertEqual(room.pause(now: now.addingTimeInterval(-60)), 0, "the clock was set back")
    }
}
