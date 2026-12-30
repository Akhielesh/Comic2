import XCTest
@testable import ComicKit

/// Where the Studio opens, what Back does, and how it comes back.
final class StudioSessionRulesTests: XCTestCase {
    private let comic = "0f8fad5b-d9cb-469f-a165-70867728950e"

    // MARK: Paths

    func testPathsOfTheStudio() {
        for path in ["/", "/?view=dashboard", "/?view=dashboard&look=ink-wash", "/?view=dashboard&design=wide-gutters",
                     "/?view=dashboard&preset=noir", "/?view=dashboard&starter=paper-boat", "/?view=settings",
                     "/?view=studio&id=" + comic, "/?view=studio&id=" + comic + "&task=pages"] {
            XCTAssertEqual(StudioPath(path)?.string, path)
        }
    }

    func testAComicStartsFromAStudioOriginal() {
        let path = StudioPath.newComic(look: "DSOriginalWest001")
        XCTAssertEqual(path.string, "/?view=dashboard&look=DSOriginalWest001")
        XCTAssertEqual(StudioPath(path.string), path)
        XCTAssertTrue(path.actsOnce, "a Studio that is already open goes there too")
        XCTAssertEqual(StudioPath.newComic(design: "DSOriginalWest001").string,
                       "/?view=dashboard&design=DSOriginalWest001")
        XCTAssertEqual(StudioPath.newComic(look: "DSOriginalNobody1").string, "/?view=dashboard")
        XCTAssertEqual(StudioPath.newComic(preset: "DSOriginalWest001").string, "/?view=dashboard")
    }

    func testPartsNobodyKnowsAreLeftOut() {
        XCTAssertEqual(StudioPath("/?view=dashboard&starter=unknown&buy=1")?.string, "/?view=dashboard")
        XCTAssertEqual(StudioPath("/?view=dashboard&look=../x")?.string, "/?view=dashboard")
        XCTAssertEqual(StudioPath("/?view=studio&id=" + comic + "&task=publish")?.string, "/?view=studio&id=" + comic)
        XCTAssertEqual(StudioPath("/?view=studio&id=" + comic.uppercased())?.string, "/?view=studio&id=" + comic)
    }

    func testOtherPlacesAreNotTheStudios() {
        for path in ["", "studio", "//example.com/", "https://example.com/", "/c/harbor-lantern", "/share/x",
                     "/auth/callback?token_hash=x", "/?view=admin", "/?view=studio", "/?view=studio&id=1",
                     "/?view=studio&view=dashboard&id=" + comic] {
            XCTAssertNil(StudioPath(path), path)
        }
    }

    func testAPlaceKnowsItsComic() throws {
        let id = try XCTUnwrap(UUID(uuidString: comic))
        XCTAssertEqual(StudioPath.comic(id, task: .pages).comicID, comic)
        XCTAssertEqual(StudioPath("/?view=studio&id=" + comic.uppercased())?.comicID, comic)
        XCTAssertNil(StudioPath.home.comicID)
        XCTAssertNil(StudioPath.newComic(preset: "noir", idea: "a fox").comicID)
    }

    func testAnIdeaTravelsInTheFragment() {
        let idea = "A fox & a lighthouse + 100% fog"
        let path = StudioPath.newComic(idea: idea)
        XCTAssertEqual(path.string, "/?view=dashboard#idea=A%20fox%20%26%20a%20lighthouse%20%2B%20100%25%20fog")
        XCTAssertEqual(StudioPath(path.string), path)
        XCTAssertNil(path.url.query?.range(of: "fox"))
        XCTAssertEqual(StudioPath("/?view=dashboard#idea=two+words"), .newComic(idea: "two words"))
        XCTAssertEqual(StudioPath.newComic(idea: String(repeating: "a", count: 4_001)).string, "/?view=dashboard")
        XCTAssertEqual(StudioPath.newComic(idea: "   ").string, "/?view=dashboard")
    }

    func testTheLongestIdeaIsCountedAsTheWebCountsIt() {
        // The web drops a longer one whole, and a person's words with it.
        XCTAssertNotEqual(StudioPath.newComic(idea: String(repeating: "🦊", count: 2_000)), .comics)
        XCTAssertEqual(StudioPath.newComic(idea: String(repeating: "🦊", count: 2_001)), .comics)
        let longest = StudioPath.newComic(starter: "paper-boat", idea: String(repeating: "字", count: 4_000))
        XCTAssertEqual(StudioPath(longest.string), longest, "An idea that takes the most room still opens.")
    }

    func testWhatWasAskedForKeepsItsWords() throws {
        for path in [StudioPath.home, .comics, .newComic(look: "DSOriginalWest001"),
                     .newComic(starter: "paper-boat", idea: "A fox & a lighthouse + 100% fog")] {
            XCTAssertEqual(StudioPath(asked: path.url), path)
        }
        XCTAssertNil(StudioPath(asked: try XCTUnwrap(URL(string: "https://example.com/?view=dashboard"))))
        XCTAssertNil(StudioPath(asked: try XCTUnwrap(URL(string: "https://comics.dreamstreamstudio.ai/c/harbor-lantern"))))
    }

    func testOnlyAPathWithSomethingInItStartsAComic() {
        XCTAssertTrue(StudioPath.newComic(look: "DSOriginalWest001").startsComic)
        XCTAssertTrue(StudioPath.newComic(starter: "paper-boat").startsComic)
        XCTAssertTrue(StudioPath.newComic(idea: "a fox").startsComic)
        XCTAssertFalse(StudioPath.newComic().startsComic, "The web shows somebody's own comics there.")
        XCTAssertFalse(StudioPath.home.startsComic)
        XCTAssertFalse(StudioPath("/?view=studio&id=" + comic)?.startsComic ?? true)
    }

    func testComingBackNeverRepeatsWhatActsOnce() throws {
        func place(_ address: String) throws -> String? {
            StudioPath(resuming: try XCTUnwrap(URL(string: address)))?.string
        }
        let site = "https://comics.dreamstreamstudio.ai"
        XCTAssertEqual(try place(site + "/"), "/")
        XCTAssertEqual(try place(site + "/?view=dashboard&starter=paper-boat#idea=x"), "/?view=dashboard")
        XCTAssertEqual(try place(site + "/?view=settings"), "/?view=settings")
        XCTAssertEqual(try place(site + "/?view=studio&id=" + comic + "&task=pages"), "/?view=studio&id=" + comic)
        XCTAssertEqual(try place(site + "/?view=later"), "/")
        XCTAssertNil(try place(site + "/auth/callback?token_hash=x&type=magiclink"))
        XCTAssertNil(try place(site + "/c/harbor-lantern"))
        XCTAssertNil(try place("https://example.com/"))
    }

    func testAPlaceAlreadyShownIsNotLoadedAgain() throws {
        let url = try XCTUnwrap(URL(string: "https://comics.dreamstreamstudio.ai/?view=studio&id=" + comic))
        let id = try XCTUnwrap(UUID(uuidString: comic))
        XCTAssertTrue(StudioPath.comic(id).isShown(at: url))
        XCTAssertFalse(StudioPath.comic(id, task: .cast).isShown(at: url), "A step is asked for each time.")
        XCTAssertFalse(StudioPath.newComic().isShown(at: url))
        XCTAssertFalse(StudioPath.comic(id).isShown(at: nil))
    }

    // MARK: Where a page comes back

    private func address(_ path: String) throws -> URL {
        try XCTUnwrap(URL(string: "https://comics.dreamstreamstudio.ai" + path))
    }

    func testAPageWhoseAddressIsGoneComesBackWhereItWas() throws {
        var place = StudioAddress(surface: .studio)
        XCTAssertNil(place.resume)
        let pages = try address("/?view=studio&id=" + comic + "&task=pages")
        place.asked(for: pages)
        place.isAt(pages)
        XCTAssertEqual(place.resume, pages, "Nobody has seen it yet, so its step is still asked for.")
        place.settled()
        place.isAt(nil)
        XCTAssertEqual(place.resume, try address("/?view=studio&id=" + comic),
                       "WebKit forgets the address of a page that ended; the comic is still the place.")
    }

    func testASignInAddressIsNoPlaceToComeBackTo() throws {
        var place = StudioAddress(surface: .studio)
        place.isAt(try address("/?view=studio&id=" + comic))
        let callback = try address("/auth/callback?token_hash=x&type=magiclink")
        place.movesOn(to: callback)
        place.isAt(callback)
        XCTAssertEqual(place.resume, try address("/?view=studio&id=" + comic))
        place.settled()
        XCTAssertEqual(place.resume, try address("/?view=studio&id=" + comic))
    }

    func testAMoveOfThePagesOwnIsWhereATryAgainGoes() throws {
        var place = StudioAddress(surface: .studio)
        place.isAt(try address("/?view=dashboard"))
        place.movesOn(to: try address("/?view=settings"))
        XCTAssertEqual(place.resume, try address("/?view=settings"))
        place.asked(for: try address("/"))
        place.movesOn(to: try address("/?view=gallery"))
        XCTAssertEqual(place.resume, try address("/"), "What the app asked for comes first.")
        var reader = StudioAddress(surface: .publication)
        reader.isAt(try address("/c/harbor-lantern"))
        reader.isAt(nil)
        XCTAssertEqual(reader.resume, try address("/c/harbor-lantern"))
    }

    func testThePlaceAskedForStaysBetweenTwoTries() throws {
        let other = "7c9e6679-7425-40de-944b-e07fc1f90ae7"
        let first = StudioPath.comic(try XCTUnwrap(UUID(uuidString: comic)))
        let second = StudioPath.comic(try XCTUnwrap(UUID(uuidString: other)))
        var place = StudioAddress(surface: .studio)
        place.isAt(first.url)
        XCTAssertTrue(place.isShowing(first, at: first.url))
        XCTAssertFalse(place.isShowing(second, at: first.url))

        place.asked(for: try address(second.string + "&task=pages"))
        place.isAt(second.url)
        XCTAssertTrue(place.isShowing(second, at: second.url), "It is on its way, so it is not asked for twice.")

        place.isAt(first.url)
        XCTAssertEqual(place.resume, try address(second.string + "&task=pages"),
                       "After a load that failed WebKit names the last page again. The comic asked for still comes.")
        XCTAssertFalse(place.isShowing(first, at: first.url), "The last page is hidden, and the next try replaces it.")
        XCTAssertFalse(place.isShowing(second, at: first.url), "Asked for again, it is tried at once.")

        place.settled()
        XCTAssertEqual(place.resume, first.url, "A load stopped on purpose leaves the last page.")
        XCTAssertTrue(place.isShowing(first, at: first.url))
        XCTAssertFalse(place.isShowing(first, at: nil))
    }

    func testOnlyARestoredWorkspaceUsesTheKeptPlace() {
        let kept = "/?view=studio&id=" + comic
        XCTAssertEqual(StudioRestore.path(saved: kept, isRestored: true, remembersPlace: false)?.string, kept)
        XCTAssertNil(StudioRestore.path(saved: kept, isRestored: false, remembersPlace: false),
                     "A place left behind is nobody's wish, and may be another person's.")
        XCTAssertNil(StudioRestore.path(saved: kept, isRestored: true, remembersPlace: true))
        XCTAssertNil(StudioRestore.path(saved: "", isRestored: true, remembersPlace: false))
    }

    func testTheKeptPlaceFollowsTheStudioAndGoesWithTheAccount() {
        XCTAssertEqual(StudioRestore.saved(from: nil, to: .newComic()), "/?view=dashboard")
        XCTAssertEqual(StudioRestore.saved(from: .home, to: .newComic()), "/?view=dashboard")
        XCTAssertEqual(StudioRestore.saved(from: .newComic(), to: nil), "", "Signing out leaves nothing.")
        XCTAssertNil(StudioRestore.saved(from: nil, to: nil), "A launch keeps what a restore is about to read.")
    }

    // MARK: Back

    func testBackAsksTheStudioUntilItIsAtItsStart() {
        XCTAssertEqual(StudioBack.step(nil), .ignore)
        XCTAssertEqual(StudioBack.step(StudioNavState(canGoBack: true, modalOpen: false)), .askStudio)
        XCTAssertEqual(StudioBack.step(StudioNavState(canGoBack: false, modalOpen: true)), .askStudio)
        XCTAssertEqual(StudioBack.step(StudioNavState(canGoBack: false, modalOpen: false)), .closeWorkspace)
        XCTAssertTrue(StudioBack.closesWorkspace(after: ["status": "root"]))
        for reply in [["status": "consumed"], ["status": "busy"], ["status": 1], "root", nil] as [Any?] {
            XCTAssertFalse(StudioBack.closesWorkspace(after: reply))
        }
    }

    func testBackLeavesWhileAnotherPlaceOpens() {
        for state in [nil, StudioNavState(canGoBack: true, modalOpen: false),
                      StudioNavState(canGoBack: false, modalOpen: true),
                      StudioNavState(canGoBack: false, modalOpen: false)] {
            XCTAssertEqual(StudioBack.step(state, hasFailed: true), .closeWorkspace,
                           "A page that did not load has no Back of its own.")
            XCTAssertEqual(StudioBack.step(state, isOpening: true), .closeWorkspace,
                           "What the hidden page would do nobody would see.")
        }
    }

    // MARK: Runs

    func testTheProcessStartsAheadOnlyWhereItServesSomebody() {
        let now = Date(timeIntervalSinceReferenceDate: 800_000_000)
        func isDue(_ change: (inout StudioWarmUp) -> Void = { _ in }) -> Bool {
            var warmUp = StudioWarmUp(isSignedIn: true, hasPage: false, isWarm: false, isInBackground: false,
                                      isLowPower: false, memoryWasShort: nil)
            change(&warmUp)
            return warmUp.isDue(at: now)
        }
        XCTAssertTrue(isDue(), "After a launch, a sign-in, or once the page was let go.")
        XCTAssertFalse(isDue { $0.isSignedIn = false }, "Signed out, the studio is seldom the next thing.")
        XCTAssertFalse(isDue { $0.hasPage = true })
        XCTAssertFalse(isDue { $0.isWarm = true }, "Once is enough.")
        XCTAssertFalse(isDue { $0.isInBackground = true })
        XCTAssertFalse(isDue { $0.isLowPower = true })
        XCTAssertFalse(isDue { $0.memoryWasShort = now.addingTimeInterval(-30) })
        XCTAssertTrue(isDue { $0.memoryWasShort = now.addingTimeInterval(-StudioWarmUp.memoryPause) })
    }

    func testRunsKeepTheLatestNewsOfEach() throws {
        let id = try XCTUnwrap(UUID(uuidString: comic))
        func run(_ name: String, _ phase: StudioRun.Phase, _ done: Int, needsYou: Bool = false) -> StudioRun {
            StudioRun(comicID: id, runID: name, kind: .pages, phase: phase, done: done, total: 4, needsYou: needsYou)
        }
        var runs = StudioRuns()
        XCTAssertNil(runs.live)
        runs.note(run("a", .started, 0))
        runs.note(run("b", .started, 0))
        runs.note(run("a", .progress, 2))
        XCTAssertEqual(runs.all.count, 2)
        XCTAssertEqual(runs.live?.done, 2)
        runs.note(run("a", .settled, 4, needsYou: true))
        XCTAssertEqual(runs.live?.runID, "b", "A run still going comes before one that settled.")
        XCTAssertTrue(runs.all.allSatisfy(\.needsYou), "The comic waits for the person, whichever run said so.")
        runs.clearSettled()
        XCTAssertEqual(runs.all.map(\.runID), ["b"])
        runs.note(run("b", .settled, 4))
        XCTAssertNil(runs.live)
        runs.note(run("c", .started, 0))
        let other = StudioRun(comicID: UUID(), runID: "z", kind: .cover, phase: .started, done: 0, total: 1, needsYou: false)
        runs.note(other)
        runs.clear(comic: id)
        XCTAssertEqual(runs.all, [other])
        for index in 0..<30 { runs.note(run("n\(index)", .started, 0)) }
        XCTAssertEqual(runs.all.count, StudioRuns.most)
        XCTAssertEqual(runs.live?.runID, "n29")
    }

    func testAComicIsWorkedOnUntilItsLastRunHasEnded() throws {
        let market = try XCTUnwrap(UUID(uuidString: comic))
        let other = UUID()
        func run(_ id: UUID, _ name: String, _ phase: StudioRun.Phase) -> StudioRun {
            StudioRun(comicID: id, runID: name, kind: .pages, phase: phase, done: 0, total: 4, needsYou: false)
        }
        var runs = StudioRuns()
        XCTAssertFalse(runs.isLive(in: market))
        runs.note(run(market, "a", .started))
        runs.note(run(market, "b", .started))
        runs.note(run(other, "c", .started))
        XCTAssertTrue(runs.isLive(in: market), "Also when the latest news is of another comic.")
        runs.note(run(market, "a", .settled))
        XCTAssertTrue(runs.isLive(in: market))
        runs.note(run(market, "b", .settled))
        XCTAssertFalse(runs.isLive(in: market))
        XCTAssertTrue(runs.isLive(in: other))
        runs.clear(comic: other)
        XCTAssertFalse(runs.isLive(in: other))
    }

    // MARK: Coming back

    private let asked = Date(timeIntervalSince1970: 1_000_000)

    func testAWakingServerIsTriedAgainQuietly() {
        var recovery = StudioRecovery()
        recovery.startOver(at: asked)
        var now = asked
        for wait in QuietRetry.delays {
            XCTAssertEqual(recovery.loadFailed(.passing, at: now), .loadAgain(after: wait))
            now += wait
        }
        XCTAssertEqual(recovery.loadFailed(.passing, at: now), .show(.unavailable), "Five quiet tries are enough.")
        recovery.pageLoaded()
        XCTAssertEqual(recovery.loadFailed(.passing, at: now), .loadAgain(after: 1))
        XCTAssertEqual(recovery.loadFailed(.offline, at: now), .show(.offline), "That is said at once.")
        XCTAssertEqual(recovery.loadFailed(.lasting, at: now), .show(.unavailable))
    }

    func testALoadNobodyAnswersIsTriedAgainForAMinute() {
        var recovery = StudioRecovery()
        recovery.startOver(at: asked)
        var now = asked + StudioRecovery.loadLimit
        XCTAssertEqual(recovery.loadTookTooLong(at: now), .loadAgain(after: 1), "As good as a dropped connection.")
        now += 1 + StudioRecovery.loadLimit
        XCTAssertEqual(recovery.loadTookTooLong(at: now), .loadAgain(after: 2))
        now += 2 + StudioRecovery.loadLimit
        XCTAssertEqual(now.timeIntervalSince(asked), 63)
        XCTAssertEqual(recovery.loadTookTooLong(at: now), .show(.unavailable), "The minute is over.")
    }

    func testNoQuietTryBeginsAfterTheMinute() {
        var recovery = StudioRecovery()
        recovery.startOver(at: asked)
        XCTAssertEqual(recovery.loadFailed(.passing, at: asked + 58), .loadAgain(after: 1))
        var other = StudioRecovery()
        other.startOver(at: asked)
        XCTAssertEqual(other.loadFailed(.passing, at: asked + 59), .show(.unavailable),
                       "Its wait would end when the minute does.")
    }

    func testTryAgainAndComingBackStartANewMinute() {
        var recovery = StudioRecovery()
        recovery.startOver(at: asked)
        XCTAssertEqual(recovery.loadFailed(.passing, at: asked + 70), .show(.unavailable))
        recovery.startOver(at: asked + 80)
        XCTAssertEqual(recovery.loadFailed(.passing, at: asked + 130), .loadAgain(after: 1))
        recovery.cameBack(at: asked + 600)
        XCTAssertEqual(recovery.loadFailed(.passing, at: asked + 650), .loadAgain(after: 1))
        XCTAssertEqual(recovery.loadFailed(.passing, at: asked + 659), .show(.unavailable))
    }

    func testAPageThatIsThereEndsTheMinute() {
        var shown = StudioRecovery()
        shown.startOver(at: asked)
        shown.pageShown()
        XCTAssertEqual(shown.processEnded(at: asked + 600), .loadAgain(after: 0))
        XCTAssertEqual(shown.loadFailed(.passing, at: asked + 620), .loadAgain(after: 1), "Counted from the end.")
        var loaded = StudioRecovery()
        loaded.startOver(at: asked)
        loaded.pageLoaded()
        XCTAssertEqual(loaded.loadFailed(.passing, at: asked + 600), .loadAgain(after: 1))
        XCTAssertEqual(loaded.loadFailed(.passing, at: asked + 659), .show(.unavailable))
    }

    func testAPageThatEndsTwiceInAMomentIsAFailure() {
        var recovery = StudioRecovery()
        XCTAssertEqual(recovery.processEnded(at: asked), .loadAgain(after: 0))
        recovery.pageLoaded()
        recovery.cameBack(at: asked + 2)
        XCTAssertEqual(recovery.processEnded(at: asked + 5), .show(.unavailable), "Also for somebody who came back.")
        XCTAssertEqual(recovery.processEnded(at: asked + 600), .loadAgain(after: 0))
        recovery.startOver(at: asked + 600)
        XCTAssertEqual(recovery.processEnded(at: asked + 601), .loadAgain(after: 0))
    }

    func testWhatCountsAsAProblem() {
        XCTAssertNil(StudioRecovery.problem(status: 200))
        XCTAssertNil(StudioRecovery.problem(status: 304))
        XCTAssertEqual(StudioRecovery.problem(status: 503), .passing)
        XCTAssertEqual(StudioRecovery.problem(status: 404), .lasting)
        XCTAssertEqual(StudioRecovery.problem(status: 500), .lasting)
        XCTAssertNil(StudioRecovery.problem(domain: "WebKitErrorDomain", code: 102))
        XCTAssertNil(StudioRecovery.problem(domain: NSURLErrorDomain, code: NSURLErrorCancelled))
        XCTAssertEqual(StudioRecovery.problem(domain: NSURLErrorDomain, code: NSURLErrorNotConnectedToInternet), .offline)
        XCTAssertEqual(StudioRecovery.problem(domain: NSURLErrorDomain, code: NSURLErrorTimedOut), .passing)
        XCTAssertEqual(StudioRecovery.problem(domain: NSURLErrorDomain, code: NSURLErrorServerCertificateUntrusted),
                       .lasting)
        XCTAssertEqual(StudioRecovery.problem(domain: "Other", code: 1), .lasting)
    }

    // MARK: Photos on their way

    func testPhotosAreKeptUntilTheStudioHasThem() {
        let now = Date(timeIntervalSince1970: 1_000_000)
        func item(_ id: String, _ age: TimeInterval = 0) -> StudioMediaLedger.Item {
            StudioMediaLedger.Item(id: id, name: id + ".jpg", heldSince: now.addingTimeInterval(-age))
        }
        var ledger = StudioMediaLedger()
        XCTAssertEqual(ledger.handOver(item("a")), [])
        XCTAssertEqual(ledger.handOver(item("b")), [])
        XCTAssertEqual(ledger.pendingCount, 0, "The page on screen has them.")
        ledger.pageStarted()
        XCTAssertEqual(ledger.pendingCount, 2)
        XCTAssertEqual(ledger.takePending(max: 1).map(\.id), ["a"])
        XCTAssertEqual(ledger.takePending(max: 5).map(\.id), ["b"])
        XCTAssertEqual(ledger.takePending(max: 5), [])
        XCTAssertEqual(ledger.acknowledge("a"), ["a"])
        XCTAssertEqual(ledger.acknowledge("a"), [])
        ledger.pageStarted()
        XCTAssertEqual(ledger.pendingCount, 1)

        var old = StudioMediaLedger(items: [item("old", 25 * 3_600), item("new", 60), item("ahead", -60)])
        XCTAssertEqual(old.expire(at: now), ["old", "ahead"])
        XCTAssertEqual(old.items.map(\.id), ["new"])
        XCTAssertEqual(StudioMediaLedger(items: [item("../x")]).items, [])

        var full = StudioMediaLedger()
        for index in 0..<StudioMediaLedger.most { XCTAssertEqual(full.handOver(item("n\(index)")), []) }
        XCTAssertEqual(full.handOver(item("last")), ["n0"], "The oldest makes room.")
    }

    func testTheRestOfAScanStaysApartFromHandedOverPhotos() {
        let now = Date(timeIntervalSince1970: 1_000_000)
        func item(_ id: String, _ age: TimeInterval = 0) -> StudioMediaLedger.Item {
            StudioMediaLedger.Item(id: id, name: id + ".jpg", heldSince: now.addingTimeInterval(-age))
        }
        var ledger = StudioMediaLedger()
        XCTAssertEqual(ledger.handOver(item("p1")), [])
        XCTAssertEqual(ledger.keepRest([item("p2"), item("p3"), item("p4")], of: "ana"), [])
        ledger.pageStarted()
        XCTAssertEqual(ledger.pendingCount, 1, "A page is never told of the rest.")
        XCTAssertEqual(ledger.takePending(max: 20).map(\.id), ["p1"], "Nor given it unasked.")
        XCTAssertEqual(ledger.rest(for: "ana").map(\.id), ["p2", "p3", "p4"], "In the order they were scanned.")
        XCTAssertEqual(ledger.rest(for: "ben"), [], "It belongs to the person who scanned it.")
        XCTAssertEqual(ledger.rest(for: nil), [])

        // Two of the three fit: chosen, they are handed over as any photo, and the third still waits.
        for page in ledger.rest(for: "ana").prefix(2) { XCTAssertEqual(ledger.handOver(page), []) }
        XCTAssertEqual(ledger.rest(for: "ana").map(\.id), ["p4"])
        XCTAssertEqual(ledger.pendingCount, 0, "The page on screen has them.")
        ledger.pageStarted()
        XCTAssertEqual(ledger.takePending(max: 20).map(\.id), ["p1", "p2", "p3"])
        XCTAssertEqual(ledger.acknowledge("p2"), ["p2"])
        XCTAssertEqual(ledger.acknowledge("p4"), ["p4"])
        XCTAssertNil(ledger.restOwner)
        XCTAssertEqual(ledger.items.map(\.id), ["p1", "p3"])
    }

    func testTheRestOfAScanGoes() {
        let now = Date(timeIntervalSince1970: 1_000_000)
        func item(_ id: String, _ age: TimeInterval = 0) -> StudioMediaLedger.Item {
            StudioMediaLedger.Item(id: id, name: id + ".jpg", heldSince: now.addingTimeInterval(-age))
        }
        var ledger = StudioMediaLedger(items: [item("photo", 60)])
        _ = ledger.keepRest([item("p2", 25 * 3_600), item("p3", 23 * 3_600)], of: "ana")
        XCTAssertEqual(ledger.expire(at: now), ["p2"], "A day after the scan.")
        XCTAssertEqual(ledger.rest.map(\.id), ["p3"])

        XCTAssertEqual(ledger.keepRest([item("n1"), item("n2")], of: "ana"), ["p3"], "A new rest takes its place.")
        XCTAssertEqual(ledger.isUsed(by: "ana"), [])
        XCTAssertEqual(ledger.isUsed(by: "ben"), ["n1", "n2"], "Another person starts with none.")
        XCTAssertEqual(ledger.items.map(\.id), ["photo"])

        let many = (0..<StudioMediaLedger.most + 3).map { item("m\($0)") }
        XCTAssertEqual(ledger.keepRest(many, of: "ana"), ["m100", "m101", "m102"], "At most a hundred are kept.")
        XCTAssertEqual(ledger.rest.map(\.id), many.prefix(StudioMediaLedger.most).map(\.id))
    }

    func testTheListOfHeldPicturesIsReadAgain() throws {
        let now = Date(timeIntervalSince1970: 1_000_000)
        let photo = StudioMediaLedger.Item(id: "a", name: "Photo 1.jpg", heldSince: now)
        let page = StudioMediaLedger.Item(id: "b", name: "Page 11.jpg", heldSince: now)
        var ledger = StudioMediaLedger(items: [photo])
        _ = ledger.keepRest([page], of: "ana")
        let read = StudioMediaLedger(saved: try XCTUnwrap(ledger.saved))
        XCTAssertEqual(read, ledger)
        XCTAssertEqual(read.rest(for: "ana"), [page])

        // The version before saved the photos alone.
        let older = StudioMediaLedger(saved: try JSONEncoder().encode([photo]))
        XCTAssertEqual(older.items, [photo])
        XCTAssertEqual(older.rest, [])
        XCTAssertEqual(StudioMediaLedger(saved: Data("[".utf8)), StudioMediaLedger())
        XCTAssertEqual(ledger.strays(among: ["a", "b", "c"]), ["c"], "A file nothing names was never finished.")
    }

    func testPhotoFilesForTheStudio() {
        let photo = StudioMediaFile(jpeg: Data([1, 2, 3]), name: "Harbor.jpg", id: "m-1")
        XCTAssertEqual(photo.fields, ["name": .string("Harbor.jpg"), "type": .string("image/jpeg"),
                                      "data": .string("AQID"), "id": .string("m-1")])
        XCTAssertNil(StudioMediaFile(jpeg: Data([1]), name: "a.jpg", id: nil).fields["id"])
        XCTAssertEqual(StudioMediaFile.answer([]), .cancelled)
        XCTAssertEqual(StudioMediaFile.answer([photo]).fields["files"], .array([.object(photo.fields)]))
        XCTAssertEqual(StudioMediaFile.unreadable(name: "a.jpg").fields["data"], .string(""))
        XCTAssertEqual(StudioMediaFile.name(from: "IMG_0042.HEIC", index: 0), "IMG_0042.jpg")
        XCTAssertEqual(StudioMediaFile.name(from: "../a/b:c", index: 0), "abc.jpg")
        XCTAssertEqual(StudioMediaFile.name(from: nil, index: 2), "Photo 3.jpg")
        XCTAssertEqual(StudioMediaFile.name(from: "…", index: 0), "Photo 1.jpg")
    }
}
