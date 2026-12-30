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

    func testATurnTakenBackSendsNothing() {
        // A look at page 3 of a comic read as far as page 12, and one the account knows nothing of.
        for var sync in [sync(place(comic, page: 12, revision: 7)), sync()] {
            let places = sync.reading
            let before = sync.pending(in: comic)
            XCTAssertTrue(sync.turned(to: 4, of: 12, in: comic, at: now))
            XCTAssertFalse(sync.takeBack(in: comic, to: before))
            XCTAssertNil(sync.rested(in: comic))
            XCTAssertNil(sync.closed(comic))
            XCTAssertEqual(sync.reading, places)
        }
    }

    func testAPageThatHadYetToGoGoesAfterATurnTakenBack() {
        var sync = sync(place(comic, page: 3, revision: 7))
        XCTAssertTrue(sync.turned(to: 4, of: 12, in: comic, at: now))
        let before = sync.pending(in: comic)
        XCTAssertTrue(sync.turned(to: 5, of: 12, in: comic, at: minutes(1)))
        XCTAssertTrue(sync.takeBack(in: comic, to: before))
        XCTAssertEqual(sync.rested(in: comic), PlaceSave(comic: comic, page: 4, lastPage: 12, readAt: now, epoch: "e1",
                                                        revision: 7))
    }

    func testATurnTakenBackBringsNothingBackThatTheAccountHasLeftBehind() {
        // A new consent, and a page read later on another device.
        for answer in [state("e2"), state("e1", place(comic, page: 9, at: minutes(2), revision: 8))] {
            var sync = sync(place(comic, page: 3, revision: 7))
            XCTAssertTrue(sync.turned(to: 4, of: 12, in: comic, at: now))
            let before = sync.pending(in: comic)
            XCTAssertTrue(sync.turned(to: 5, of: 12, in: comic, at: minutes(1)))
            sync.ask()
            _ = sync.took(answer, now: minutes(3))
            XCTAssertFalse(sync.takeBack(in: comic, to: before))
            XCTAssertNil(sync.closed(comic))
        }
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

    func testARefusedPageGoesOnceTheAccountHasBeenReadAgain() throws {
        var sync = sync(place(comic, page: 3, revision: 7))
        XCTAssertFalse(sync.isDue(.refused, now: now))
        let first = try XCTUnwrap(read(4, in: &sync, at: minutes(3)))
        XCTAssertNil(sync.answered(first, .refused))
        XCTAssertTrue(sync.isDue(.refused, now: minutes(3)), "it was read less than five minutes ago")
        XCTAssertTrue(sync.isBusy, "the app is given the time for it")
        XCTAssertNil(read(5, in: &sync, at: minutes(4)))
        XCTAssertTrue(sync.hurry().isEmpty)
        sync.ask()
        // Another device was on page 9 in between; the person is here now.
        let next = sync.took(state("e1", place(comic, page: 9, at: minutes(2), revision: 8)), now: minutes(5))
        XCTAssertEqual(next, [PlaceSave(comic: comic, page: 5, lastPage: 12, readAt: minutes(4), epoch: "e1", revision: 8)])
        XCTAssertFalse(sync.isDue(.refused, now: minutes(5)))
        XCTAssertNil(sync.answered(next[0], .saved(revision: 9)))
        XCTAssertFalse(sync.isBusy)

        // The other device was there once more.
        let later = try XCTUnwrap(read(6, in: &sync, at: minutes(6)))
        XCTAssertNil(sync.answered(later, .refused))
        XCTAssertTrue(sync.isDue(.refused, now: minutes(6)))
    }

    func testARefusedPageOfAComicClosedMeanwhileStillGoes() throws {
        var sync = sync(place(comic, page: 3, revision: 7))
        XCTAssertTrue(sync.turned(to: 4, of: 12, in: comic, at: minutes(3)))
        let last = try XCTUnwrap(sync.closed(comic))
        XCTAssertNil(sync.answered(last, .refused))
        XCTAssertTrue(sync.isBusy)
        sync.ask()
        let next = sync.took(state("e1", place(comic, page: 9, at: minutes(2), revision: 8)), now: minutes(4))
        XCTAssertEqual(next.map(\.page), [4])
        XCTAssertNil(sync.answered(next[0], .refused))
        XCTAssertFalse(sync.isDue(.refused, now: minutes(4)))
        XCTAssertFalse(sync.isBusy, "and is then let go")
    }

    func testAPageTurnedBackToWhileARefusalIsLookedIntoGoesToo() throws {
        var sync = sync(place(comic, page: 3, revision: 7))
        let first = try XCTUnwrap(read(4, in: &sync))
        XCTAssertNil(sync.answered(first, .refused))
        XCTAssertNil(read(3, in: &sync, at: minutes(1)), "the account may have another page by now")
        sync.ask()
        let next = sync.took(state("e1", place(comic, page: 9, at: now, revision: 8)), now: minutes(2))
        XCTAssertEqual(next.map(\.page), [3])
    }

    func testAComicTheAccountNeverTakesIsAskedAboutOnceEachTimeItIsOpened() throws {
        var sync = sync()
        for _ in 0..<2 {
            let first = try XCTUnwrap(read(4, in: &sync))
            XCTAssertNil(sync.answered(first, .refused))
            XCTAssertTrue(sync.isDue(.refused, now: now))
            sync.ask()
            let second = sync.took(state(), now: now)
            XCTAssertEqual(second.map(\.page), [4])
            XCTAssertNil(sync.answered(second[0], .refused))
            XCTAssertFalse(sync.isDue(.refused, now: now))
            XCTAssertNil(read(5, in: &sync))
            XCTAssertTrue(sync.hurry().isEmpty)
            XCTAssertNil(sync.closed(comic))
            XCTAssertFalse(sync.isBusy)
            // The next read of the account, for any other reason.
            sync.ask()
            XCTAssertTrue(sync.took(state(), now: minutes(6)).isEmpty)
        }
    }

    func testARefusalTheAccountDoesNotExplainIsTriedWithTheNextTurn() throws {
        var sync = sync(place(comic, page: 3, revision: 7))
        let first = try XCTUnwrap(read(4, in: &sync))
        XCTAssertNil(sync.answered(first, .refused))
        sync.ask()
        XCTAssertTrue(sync.took(nil, now: now).isEmpty, "not at once again")
        XCTAssertFalse(sync.isBusy)
        XCTAssertFalse(sync.isDue(.refused, now: now))
        XCTAssertEqual(read(5, in: &sync)?.page, 5)
    }

    func testAComicTheAccountDoesNotTakeLeavesTheOthersAlone() throws {
        var sync = sync()
        let first = try XCTUnwrap(read(4, in: &sync))
        XCTAssertNil(read(5, in: &sync))
        XCTAssertNil(sync.answered(first, .refused), "the page that waited is not tried either")
        XCTAssertTrue(sync.turned(to: 2, of: 8, in: other, at: now))
        XCTAssertEqual(sync.rested(in: other)?.comic, other)
        sync.forget(comic)
        XCTAssertFalse(sync.isDue(.refused, now: now), "nobody asks about a comic that is gone")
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
        _ = sync.took(state("e2", place(comic, page: 4, at: minutes(20), revision: 1)), now: minutes(30))
        XCTAssertEqual(sync.reading?.place(in: comic)?.readAt, minutes(20), "revisions start again with a new consent")
    }

    func testNoPlaceIsFromTheFuture() {
        var sync = ReadingSync()
        let inAYear = minutes(365 * 24 * 60)
        sync.ask()
        _ = sync.took(state("e1", place(comic, page: 4, at: inAYear, revision: 1)), now: minutes(1))
        XCTAssertEqual(sync.reading?.place(in: comic)?.readAt, minutes(1))
        sync.ask()
        _ = sync.took(state("e1", place(comic, page: 4, at: inAYear, revision: 1)), now: minutes(9))
        XCTAssertEqual(sync.reading?.place(in: comic)?.readAt, minutes(1), "it does not grow younger with each read")
        XCTAssertEqual(sync.reading?.places(now: inAYear), [], "and it ends")

        var own = ReadingRecord()
        own.read(page: 9, edition: "en", now: minutes(2))
        XCTAssertEqual(sync.reading?.place(in: comic)?.isNewer(than: own), false, "a page read here since is the newer")
    }

    func testAPageSavedElsewhereSinceIsNewerWhateverTheClocksSay() throws {
        // This device is ten minutes ahead.
        var sync = sync()
        let save = try XCTUnwrap(read(5, in: &sync, at: minutes(10)))
        XCTAssertNil(sync.answered(save, .saved(revision: 1)))
        var own = ReadingRecord()
        own.read(page: 5, edition: "en", now: minutes(10))
        for _ in 0..<2 {
            sync.ask()
            _ = sync.took(state("e1", place(comic, page: 9, at: minutes(5), revision: 2)), now: minutes(16))
            let elsewhere = try XCTUnwrap(sync.reading?.place(in: comic))
            XCTAssertTrue(elsewhere.isNewer(than: own))
            var since = own
            since.read(page: 6, edition: "en", now: minutes(11))
            XCTAssertFalse(elsewhere.isNewer(than: since))
        }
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

    func testAPageStillOnItsWayDoesNotBringAComicBackThatIsGone() throws {
        for answer in [PlaceSave.Answer.saved(revision: 8), .refused, .unknown] {
            var sync = sync(place(other, page: 2, revision: 7))
            let save = try XCTUnwrap(read(4, in: &sync))
            sync.forget(comic)
            XCTAssertFalse(sync.isBusy)
            XCTAssertNil(sync.answered(save, answer))
            XCTAssertEqual(sync.reading?.places.map(\.comic), [other])
            XCTAssertFalse(sync.isBusy)
        }
    }

    // MARK: When to ask

    func testTheAccountIsReadAgainAfterFiveMinutes() {
        let sync = sync()
        XCTAssertFalse(sync.isDue(.comingBack, now: minutes(4.9)))
        XCTAssertTrue(sync.isDue(.comingBack, now: minutes(5)))
        XCTAssertTrue(sync.isDue(.comingBack, now: minutes(-1)), "the clock was put back")
        XCTAssertTrue(sync.isDue(.pull, now: now))
    }

    func testOnlyASignInAndTheReadingPageFindOutWhetherItWasTurnedOnElsewhere() {
        let sync = ReadingSync(reading: state(isOn: false), readAt: now)
        XCTAssertFalse(sync.isDue(.comingBack, now: minutes(60)))
        XCTAssertFalse(sync.isDue(.pull, now: minutes(60)))
        XCTAssertTrue(sync.isDue(.signIn, now: now))
        XCTAssertTrue(sync.isDue(.readingPage, now: now))
    }

    func testAnAccountThatNeverAnsweredIsAskedAgain() {
        var sync = ReadingSync()
        for moment in [ReadingSyncMoment.comingBack, .pull, .signIn, .readingPage] {
            XCTAssertTrue(sync.isDue(moment, now: now))
        }
        sync.ask()
        XCTAssertTrue(sync.took(nil, now: now).isEmpty)
        XCTAssertTrue(sync.isDue(.comingBack, now: now), "the read after the sign-in failed")
        sync.ask()
        _ = sync.took(state(isOn: false), now: now)
        XCTAssertFalse(sync.isDue(.comingBack, now: minutes(60)))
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
