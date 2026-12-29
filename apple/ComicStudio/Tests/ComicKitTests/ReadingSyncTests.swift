import Foundation
import XCTest
@testable import ComicKit

/// Which pages go to the account, and when.
final class ReadingSyncTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private let comic = LibrarySamples.slug(1)
    private let other = LibrarySamples.slug(2)

    private func minutes(_ count: Double) -> Date { now.addingTimeInterval(count * 60) }

    private func place(_ comic: String, page: Int, of lastPage: Int = 12, at date: Date? = nil,
                       revision: Int) -> SyncedPlace {
        SyncedPlace(comic: comic, page: page, lastPage: lastPage, readAt: date ?? now, revision: revision)!
    }

    private func state(_ epoch: String = "e1", isOn: Bool = true, _ places: SyncedPlace...) -> SyncedReading {
        SyncedReading(isOn: isOn, epoch: epoch, places: places)
    }

    private func sync(_ places: SyncedPlace...) -> ReadingSync {
        ReadingSync(reading: SyncedReading(isOn: true, epoch: "e1", places: places), readAt: now)
    }

    /// Turns to a page and lets it rest.
    private func read(_ page: Int, in sync: inout ReadingSync, at date: Date? = nil) -> PlaceSave? {
        guard sync.turned(to: page, of: 12, in: comic, at: date ?? now) else { return nil }
        return sync.rested(in: comic)
    }

    // MARK: Consent

    func testNothingIsSavedBeforeItIsTurnedOn() {
        for var sync in [ReadingSync(), ReadingSync(reading: state(isOn: false), readAt: now)] {
            XCTAssertFalse(sync.turned(to: 4, of: 12, in: comic, at: now))
            XCTAssertNil(sync.rested(in: comic))
            XCTAssertTrue(sync.hurry().isEmpty)
            // Turning it on does not send what was read before.
            sync.ask()
            XCTAssertTrue(sync.took(state("e2"), now: now).isEmpty)
            XCTAssertNil(sync.closed(comic))
            XCTAssertEqual(read(5, in: &sync)?.epoch, "e2")
        }
    }

    func testANewConsentDropsWhatWasReadUnderTheOldOne() {
        var sync = sync(place(comic, page: 3, revision: 7))
        XCTAssertTrue(sync.turned(to: 4, of: 12, in: comic, at: now))
        sync.ask()
        XCTAssertNil(sync.closed(comic), "it waits for the answer")
        XCTAssertTrue(sync.took(state("e2"), now: now).isEmpty, "the person cleared their places on another device")
        XCTAssertFalse(sync.isBusy)
        XCTAssertEqual(read(5, in: &sync), PlaceSave(comic: comic, page: 5, lastPage: 12, readAt: now, epoch: "e2", revision: 0))
    }

    func testTurningItOffEndsSaving() {
        var sync = sync()
        XCTAssertTrue(sync.turned(to: 4, of: 12, in: comic, at: now))
        sync.ask()
        XCTAssertTrue(sync.took(state("e2", isOn: false), now: now).isEmpty)
        XCTAssertNil(sync.closed(comic))
        XCTAssertFalse(sync.turned(to: 5, of: 12, in: comic, at: now))
    }

    // MARK: The pages

    func testAPageGoesOnceItHasRested() {
        var sync = sync(place(comic, page: 3, revision: 7))
        XCTAssertTrue(sync.turned(to: 4, of: 12, in: comic, at: now))
        XCTAssertFalse(sync.isBusy)
        XCTAssertTrue(sync.turned(to: 6, of: 12, in: comic, at: minutes(1)))
        XCTAssertEqual(sync.rested(in: comic), PlaceSave(comic: comic, page: 6, lastPage: 12, readAt: minutes(1),
                                                        epoch: "e1", revision: 7))
        XCTAssertTrue(sync.isBusy)
    }

    func testAPageTheAccountHasIsNotSentAgain() {
        var sync = sync(place(comic, page: 3, revision: 7))
        XCTAssertFalse(sync.turned(to: 3, of: 12, in: comic, at: now))
        XCTAssertTrue(sync.turned(to: 4, of: 12, in: comic, at: now))
        XCTAssertFalse(sync.turned(to: 3, of: 12, in: comic, at: now), "back again before the other one rested")
        XCTAssertNil(sync.closed(comic))
    }

    func testAPageThatIsNoPlaceIsNotSent() {
        var sync = sync()
        XCTAssertFalse(sync.turned(to: 0, of: 12, in: comic, at: now), "the cover")
        XCTAssertFalse(sync.turned(to: 13, of: 12, in: comic, at: now))
        XCTAssertFalse(sync.turned(to: 1, of: 501, in: comic, at: now))
        XCTAssertFalse(sync.turned(to: 1, of: 12, in: "no-comic", at: now))
    }

    func testOneSaveIsOutAtATimeAndTheLatestPageWins() throws {
        var sync = sync()
        let first = try XCTUnwrap(read(4, in: &sync))
        XCTAssertEqual(first.revision, 0)
        XCTAssertNil(read(5, in: &sync))
        XCTAssertNil(read(6, in: &sync, at: minutes(1)))
        let next = try XCTUnwrap(sync.answered(first, .saved(revision: 1)))
        XCTAssertEqual(next, PlaceSave(comic: comic, page: 6, lastPage: 12, readAt: minutes(1), epoch: "e1", revision: 1))
        XCTAssertNil(sync.answered(next, .saved(revision: 2)))
        XCTAssertEqual(sync.reading?.places, [place(comic, page: 6, at: minutes(1), revision: 2)])
        XCTAssertFalse(sync.isBusy)
    }

    func testAPageThatHasNotRestedWaitsAfterTheAnswerToo() throws {
        var sync = sync()
        let first = try XCTUnwrap(read(4, in: &sync))
        XCTAssertTrue(sync.turned(to: 5, of: 12, in: comic, at: now))
        XCTAssertNil(sync.answered(first, .saved(revision: 1)))
        XCTAssertEqual(sync.rested(in: comic)?.page, 5)
    }

    func testTurningBackToThePageOnItsWaySendsNothingMore() throws {
        var sync = sync()
        let first = try XCTUnwrap(read(4, in: &sync))
        XCTAssertNil(read(5, in: &sync))
        XCTAssertNil(read(4, in: &sync))
        XCTAssertNil(sync.answered(first, .saved(revision: 1)))
        XCTAssertNil(sync.closed(comic))
    }

    func testEachComicIsSavedByItself() throws {
        var sync = sync()
        let first = try XCTUnwrap(read(4, in: &sync))
        XCTAssertTrue(sync.turned(to: 2, of: 8, in: other, at: now))
        let second = try XCTUnwrap(sync.closed(other))
        XCTAssertEqual(second.comic, other)
        XCTAssertNil(sync.answered(second, .saved(revision: 2)))
        XCTAssertNil(sync.answered(first, .saved(revision: 1)))
        XCTAssertEqual(sync.reading?.places.map(\.comic), [comic, other], "the one answered last comes first")
    }

    func testClosingTheReaderSendsThePageAtOnce() throws {
        var sync = sync()
        XCTAssertTrue(sync.turned(to: 4, of: 12, in: comic, at: now))
        XCTAssertEqual(sync.closed(comic)?.page, 4)
        // Closed while a save is out: the last page follows it.
        var busy = self.sync()
        let first = try XCTUnwrap(read(4, in: &busy))
        XCTAssertTrue(busy.turned(to: 5, of: 12, in: comic, at: now))
        XCTAssertNil(busy.closed(comic))
        XCTAssertEqual(busy.answered(first, .saved(revision: 1))?.page, 5)
    }

    func testLeavingTheAppSendsEveryOpenPageAtOnce() {
        var sync = sync()
        XCTAssertTrue(sync.turned(to: 4, of: 12, in: comic, at: now))
        XCTAssertTrue(sync.turned(to: 2, of: 8, in: other, at: now))
        XCTAssertEqual(sync.hurry().map(\.page), [4, 2])
        XCTAssertTrue(sync.isBusy)
    }

    func testAComicReadToItsEndIsSavedOnItsLastPage() throws {
        var sync = sync(place(comic, page: 11, revision: 7))
        let save = try XCTUnwrap(read(12, in: &sync))
        XCTAssertNil(sync.answered(save, .saved(revision: 8)))
        XCTAssertEqual(sync.reading?.place(in: comic)?.isAtTheEnd, true)
        XCTAssertNil(read(12, in: &sync), "the End card after it changes nothing")
    }

    // MARK: No answer

    func testAPageWithoutAnAnswerGoesWithTheNextTurn() throws {
        var sync = sync()
        let first = try XCTUnwrap(read(4, in: &sync))
        XCTAssertNil(sync.answered(first, .unknown))
        XCTAssertFalse(sync.isBusy)
        XCTAssertEqual(read(5, in: &sync)?.page, 5)
    }

    func testAPageWithoutAnAnswerGoesWhenTheConnectionIsBack() throws {
        var sync = sync()
        let first = try XCTUnwrap(read(4, in: &sync))
        XCTAssertNil(sync.answered(first, .unknown))
        XCTAssertEqual(sync.hurry(), [first])
    }

    func testNothingWaitsForAComicThatIsClosed() throws {
        var sync = sync()
        let first = try XCTUnwrap(read(4, in: &sync))
        XCTAssertNil(sync.closed(comic))
        XCTAssertNil(sync.answered(first, .unknown))
        XCTAssertTrue(sync.hurry().isEmpty)
        XCTAssertFalse(sync.isBusy)
    }

    func testANewerPageIsTriedOnceAfterOneWithoutAnAnswer() throws {
        var sync = sync()
        let first = try XCTUnwrap(read(4, in: &sync))
        XCTAssertNil(read(5, in: &sync))
        let second = try XCTUnwrap(sync.answered(first, .unknown))
        XCTAssertEqual(second.page, 5)
        XCTAssertNil(sync.answered(second, .unknown))
        XCTAssertFalse(sync.isBusy)
    }

    // MARK: Refused

    func testARefusalEndsSavingUntilTheAccountIsReadAgain() throws {
        var sync = sync(place(comic, page: 3, revision: 7))
        let first = try XCTUnwrap(read(4, in: &sync))
        XCTAssertNil(sync.answered(first, .refused))
        XCTAssertNil(read(5, in: &sync, at: minutes(3)))
        XCTAssertTrue(sync.hurry().isEmpty)
        XCTAssertNil(sync.closed(comic))
        XCTAssertFalse(sync.isBusy)

        XCTAssertNil(read(6, in: &sync, at: minutes(4)))
        sync.ask()
        // Another device was on page 9 in between; the person is here now.
        XCTAssertTrue(sync.took(state("e1", place(comic, page: 9, at: minutes(2), revision: 8)), now: minutes(5)).isEmpty)
        XCTAssertEqual(sync.hurry(), [PlaceSave(comic: comic, page: 6, lastPage: 12, readAt: minutes(4), epoch: "e1",
                                                revision: 8)])
    }

    func testAComicTheAccountDoesNotTakeLeavesTheOthersAlone() throws {
        var sync = sync()
        let first = try XCTUnwrap(read(4, in: &sync))
        XCTAssertNil(read(5, in: &sync))
        XCTAssertNil(sync.answered(first, .refused), "the page that waited is not tried either")
        XCTAssertTrue(sync.turned(to: 2, of: 8, in: other, at: now))
        XCTAssertEqual(sync.rested(in: other)?.comic, other)
    }

    func testARevisionThatGoesBackIsNoSave() throws {
        var sync = sync(place(comic, page: 3, revision: 7))
        let first = try XCTUnwrap(read(4, in: &sync))
        XCTAssertNil(sync.answered(first, .saved(revision: 6)))
        XCTAssertEqual(sync.reading?.place(in: comic)?.page, 3)
        XCTAssertNil(read(5, in: &sync))
    }

    // MARK: Asking

    func testNothingIsSavedWhileTheAccountIsAsked() {
        var sync = sync(place(comic, page: 3, revision: 7))
        sync.ask()
        XCTAssertNil(read(4, in: &sync))
        XCTAssertTrue(sync.isBusy)
        let next = sync.took(state("e1", place(comic, page: 3, revision: 7)), now: now)
        XCTAssertEqual(next.map(\.page), [4])
        XCTAssertEqual(next.map(\.revision), [7])
    }

    func testNoAnswerChangesNothing() {
        var sync = sync(place(comic, page: 3, revision: 7))
        let before = sync
        sync.ask()
        XCTAssertTrue(sync.took(nil, now: minutes(9)).isEmpty)
        XCTAssertEqual(sync, before)
    }

    func testAPageOlderThanWhatWasReadElsewhereIsDropped() throws {
        var sync = sync(place(comic, page: 3, revision: 7))
        let first = try XCTUnwrap(read(4, in: &sync))
        XCTAssertNil(sync.answered(first, .unknown))
        sync.ask()
        XCTAssertTrue(sync.took(state("e1", place(comic, page: 10, at: minutes(30), revision: 8)), now: minutes(40)).isEmpty)
        XCTAssertTrue(sync.hurry().isEmpty)
        XCTAssertEqual(sync.reading?.place(in: comic)?.page, 10)
    }

    func testAPageSavedHereKeepsThisDevicesTime() throws {
        var sync = sync()
        let save = try XCTUnwrap(read(4, in: &sync))
        XCTAssertNil(sync.answered(save, .saved(revision: 1)))
        sync.ask()
        // The server's clock is ahead.
        _ = sync.took(state("e1", place(comic, page: 4, at: minutes(20), revision: 1)), now: minutes(1))
        XCTAssertEqual(sync.reading?.place(in: comic)?.readAt, now)
        sync.ask()
        _ = sync.took(state("e2", place(comic, page: 4, at: minutes(20), revision: 1)), now: minutes(2))
        XCTAssertEqual(sync.reading?.place(in: comic)?.readAt, minutes(20), "revisions start again with a new consent")
    }

    func testAnAnswerAfterSigningOutIsNobodys() throws {
        var sync = sync()
        let save = try XCTUnwrap(read(4, in: &sync))
        sync = ReadingSync()
        XCTAssertNil(sync.answered(save, .saved(revision: 1)))
        XCTAssertEqual(sync, ReadingSync())
    }

    func testAComicThatIsGoneLeavesNothing() {
        var sync = sync(place(comic, page: 3, revision: 7), place(other, page: 2, revision: 8))
        XCTAssertTrue(sync.turned(to: 4, of: 12, in: comic, at: now))
        sync.forget(comic)
        XCTAssertNil(sync.closed(comic))
        XCTAssertEqual(sync.reading?.places.map(\.comic), [other])
    }

    // MARK: When to ask

    func testTheAccountIsReadAgainAfterFiveMinutes() {
        let sync = sync()
        XCTAssertFalse(sync.isDue(.comingBack, now: minutes(4.9)))
        XCTAssertTrue(sync.isDue(.comingBack, now: minutes(5)))
        XCTAssertTrue(sync.isDue(.comingBack, now: minutes(-1)), "the clock was put back")
        XCTAssertTrue(sync.isDue(.pull, now: now))
    }

    func testOnlyASignInAndTheReadingPageFindOutWhetherItIsOn() {
        for sync in [ReadingSync(), ReadingSync(reading: state(isOn: false), readAt: now)] {
            XCTAssertFalse(sync.isDue(.comingBack, now: minutes(60)))
            XCTAssertFalse(sync.isDue(.pull, now: minutes(60)))
            XCTAssertTrue(sync.isDue(.signIn, now: now))
            XCTAssertTrue(sync.isDue(.readingPage, now: now))
        }
    }

    func testAChangeIsDoneOnlyWhenTheAnswerSaysSo() {
        let on = state("e1", place(comic, page: 3, revision: 7))
        let off = state("e2", isOn: false)
        XCTAssertTrue(ReadingSyncAction.enable.isDone(in: on))
        XCTAssertFalse(ReadingSyncAction.enable.isDone(in: off))
        XCTAssertTrue(ReadingSyncAction.disable.isDone(in: off))
        XCTAssertFalse(ReadingSyncAction.disable.isDone(in: on))
        XCTAssertFalse(ReadingSyncAction.clear.isDone(in: on))
        XCTAssertTrue(ReadingSyncAction.clear.isDone(in: state("e2")))
        XCTAssertTrue(ReadingSyncAction.clear.isDone(in: off))
    }
}
