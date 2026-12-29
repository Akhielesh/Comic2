import Foundation
import XCTest
@testable import ComicKit

/// A deletion that was never answered, kept between sheets and launches.
final class DeletionDoubtTests: XCTestCase {
    private let mira = "11111111-2222-4333-8444-555555555555"
    private var kept: KeptDoubt!

    override func setUp() {
        super.setUp()
        kept = KeptDoubt()
    }

    override func tearDown() {
        kept.remove()
        super.tearDown()
    }

    func testItIsThereForTheNextSheetAndTheNextLaunch() throws {
        XCTAssertNil(kept.doubt.request)
        let asked = try XCTUnwrap(kept.doubt.begin(mira))
        XCTAssertEqual(kept.doubt.request, asked)
        XCTAssertEqual(kept.doubt.request(of: mira), asked)
        XCTAssertEqual(asked.notice, AccountDeletion.uncertainNotice(day: "January 9, 2027"))
        kept.doubt.forget()
        XCTAssertNil(kept.doubt.request)
    }

    func testItIsAboutOneAccount() {
        _ = kept.doubt.begin(mira)
        XCTAssertNil(kept.doubt.request(of: "99999999-2222-4333-8444-555555555555"))
        XCTAssertNil(kept.doubt.request(of: nil))
    }

    func testAnAnswerFromBeforeTheRequestSettlesNothing() throws {
        kept.doubt.settle(nil)
        let first = try XCTUnwrap(kept.doubt.begin(mira))
        kept.now += 60
        let second = try XCTUnwrap(kept.doubt.begin(mira))
        kept.doubt.settle(nil)
        kept.doubt.settle(first)
        XCTAssertEqual(kept.doubt.request, second)
        kept.doubt.settle(second)
        XCTAssertNil(kept.doubt.request)
    }

    func testNobodyIsToldToComeBackBeforeADayThatHasPassed() {
        _ = kept.doubt.begin(mira)
        kept.now += 29 * 86_400
        XCTAssertNotNil(kept.doubt.request)
        kept.now += 86_400
        XCTAssertNil(kept.doubt.request)
    }

    func testOnlyTheAccountAndTheDayAreKept() {
        _ = kept.doubt.begin(mira)
        let stored = kept.settings.dictionary(forKey: "account.deletionAsked")
        XCTAssertEqual(stored?.keys.sorted(), ["account", "due"])
    }
}

/// The doubt in settings of its own, with a clock the test moves. It starts on December 10, 2026.
final class KeptDoubt {
    private final class Clock: @unchecked Sendable {
        var now = Date(timeIntervalSince1970: 1_796_904_000)
    }

    let settings: UserDefaults
    private let suite = "deletion-doubt-\(UUID().uuidString)"
    private let clock = Clock()

    var now: Date {
        get { clock.now }
        set { clock.now = newValue }
    }

    init() {
        settings = UserDefaults(suiteName: suite)!
    }

    /// A new one each time, as after a launch.
    var doubt: DeletionDoubt {
        let clock = self.clock
        return DeletionDoubt(settings: settings, now: { clock.now })
    }

    func remove() {
        settings.removePersistentDomain(forName: suite)
    }
}
