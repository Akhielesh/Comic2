import Foundation
import XCTest
@testable import ComicKit

/// Read to me's bar that opens with a picture book (§ 5.9).
final class ReadyReadingTests: XCTestCase {
    private let suite = "ReadyReadingTests"
    private var defaults: UserDefaults!

    override func setUp() {
        super.setUp()
        defaults = UserDefaults(suiteName: suite)
        defaults.removePersistentDomain(forName: suite)
    }

    override func tearDown() {
        defaults.removePersistentDomain(forName: suite)
        super.tearDown()
    }

    func testItOpensUnlessSomethingSpeaksAgainstIt() {
        let pictureBook = ReadyReading(isMeantForIt: true, hasWords: true, usesVoiceOverOrSwitchControl: false,
                                       isGlance: false, hasRoom: true)
        XCTAssertTrue(pictureBook.opens)
        let exceptions: [(String, (inout ReadyReading) -> Void)] = [
            ("any other comic", { $0.isMeantForIt = false }),
            ("an edition without words", { $0.hasWords = false }),
            ("VoiceOver or Switch Control", { $0.usesVoiceOverOrSwitchControl = true }),
            ("Look inside", { $0.isGlance = true }),
            ("a reading that was asked for or came back", { $0.isReading = true }),
            ("closed here before", { $0.wasClosed = true }),
            ("no room", { $0.hasRoom = false })
        ]
        for (name, change) in exceptions {
            var reading = pictureBook
            change(&reading)
            XCTAssertFalse(reading.opens, name)
        }
    }

    func testThePageStaysLargeBesideIt() {
        func fits(_ width: Double, _ height: Double, bar: Double = 118, _ aspect: Double = 3.0 / 4) -> Bool {
            ReadyReading.leavesRoom(width: width, height: height, bar: bar, pageAspect: aspect)
        }
        for aspect in [2.0 / 3, 3.0 / 4, 4.0 / 5, 1, 4.0 / 3] {
            XCTAssertTrue(fits(393, 759, aspect), "an iPhone held upright, \(aspect)")
            XCTAssertTrue(fits(375, 647, aspect), "a small one, \(aspect)")
            XCTAssertTrue(fits(820, 1_136, aspect), "an iPad held upright, \(aspect)")
            XCTAssertTrue(fits(1_133, 700, aspect), "a small iPad on its side, \(aspect)")
            XCTAssertFalse(fits(734, 372, bar: 70, aspect), "an iPhone on its side, \(aspect)")
        }
        XCTAssertFalse(fits(393, 759, bar: 300, 2.0 / 3), "the bar at the largest text sizes")
        XCTAssertFalse(fits(393, 100), "less than the bar itself")
        XCTAssertFalse(fits(0, 0), "before there is a screen")
    }

    func testAClosedBarIsRememberedForAComicOfTheLibrary() {
        let lantern = LibrarySamples.slug(1), unlisted = LibrarySamples.slug(2)
        let closed = ClosedReadings(defaults: defaults)
        XCTAssertTrue(closed.isEmpty)
        closed.note(lantern, isKept: true)
        closed.note(unlisted, isKept: false)
        XCTAssertTrue(closed.contains(lantern))
        XCTAssertTrue(closed.contains(unlisted))

        let nextRun = ClosedReadings(defaults: defaults)
        XCTAssertTrue(nextRun.contains(lantern))
        XCTAssertFalse(nextRun.contains(unlisted), "nothing of it stays on this device")

        nextRun.forget()
        XCTAssertFalse(closed.contains(lantern))
        XCTAssertTrue(ClosedReadings(defaults: defaults).isEmpty)
    }

    func testOnlySoManyAreRemembered() {
        let closed = ClosedReadings(defaults: defaults)
        for number in 0...ClosedReadings.most { closed.note("comic \(number)", isKept: true) }
        XCTAssertFalse(closed.contains("comic 0"))
        XCTAssertTrue(closed.contains("comic 1"))
        closed.note("comic 1", isKept: true)
        closed.note("one more", isKept: true)
        XCTAssertTrue(closed.contains("comic 1"), "closed again just now")
        XCTAssertFalse(closed.contains("comic 2"))
    }

    func testWithoutAPlaceToKeepThemTheyGoWithTheApp() {
        let closed = ClosedReadings(defaults: nil)
        closed.note(LibrarySamples.slug(1), isKept: true)
        XCTAssertTrue(closed.contains(LibrarySamples.slug(1)))
        XCTAssertFalse(ClosedReadings(defaults: nil).contains(LibrarySamples.slug(1)))
    }

    /// A comic that was withdrawn, or shows only to people with its link now, leaves nothing behind.
    func testAComicThatIsForgottenTakesItsClosedBarWithIt() throws {
        let gone = LibrarySamples.slug(1), stays = LibrarySamples.slug(2)
        let places = ReadingPlaceStore(defaults: defaults), closed = ClosedReadings(defaults: defaults)
        closed.note(gone, isKept: true)
        closed.note(stays, isKept: true)

        places.forget(gone)
        XCTAssertFalse(closed.contains(gone))
        XCTAssertTrue(closed.contains(stays))
        XCTAssertFalse(defaults.dictionaryRepresentation().values.contains { ($0 as? [String])?.contains(gone) == true })

        places.forget(stays)
        XCTAssertTrue(closed.isEmpty)
        XCTAssertNil(defaults.object(forKey: ClosedReadings.key))
    }

    func testATurnTakenBackLeavesTheBarClosed() {
        let lantern = LibrarySamples.slug(1)
        let places = ReadingPlaceStore(defaults: defaults), closed = ClosedReadings(defaults: defaults)
        closed.note(lantern, isKept: true)
        places.putBack(places.kept(of: lantern), of: lantern)
        XCTAssertTrue(closed.contains(lantern))
    }

    func testClearingTheReadingHistoryForgetsThemToo() {
        ClosedReadings(defaults: defaults).note(LibrarySamples.slug(1), isKept: true)
        let history = ReadingHistory(defaults: defaults)
        XCTAssertFalse(history.isEmpty)
        XCTAssertEqual(history.slugs, [], "it is no comic that was read")
        history.clear()
        XCTAssertTrue(history.isEmpty)
        XCTAssertFalse(ClosedReadings(defaults: defaults).contains(LibrarySamples.slug(1)))
    }
}
