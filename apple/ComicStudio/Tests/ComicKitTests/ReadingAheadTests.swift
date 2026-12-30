import XCTest
@testable import ComicKit

/// The comic that is open comes onto the device while it is read: when, in which order, and what goes before it.
final class ReadingAheadTests: XCTestCase {
    private func url(_ page: Int) -> URL { OfflineFixture.url("page-\(page).webp") }

    // MARK: When

    func testItIsOnlyForTheLibrarysComicOnTheScreenAndCostsNothing() {
        let good = ReadingAhead.Standing(connection: .unmetered, isLowPower: false, isKeepable: true, isGlance: false,
                                         isDownloading: false, isInFront: true)
        XCTAssertTrue(good.isAllowed)
        func isAllowed(_ change: (inout ReadingAhead.Standing) -> Void) -> Bool {
            var standing = good
            change(&standing)
            return standing.isAllowed
        }
        XCTAssertFalse(isAllowed { $0.connection = .cellular })
        XCTAssertFalse(isAllowed { $0.connection = .lowData })
        XCTAssertFalse(isAllowed { $0.connection = .offline })
        XCTAssertFalse(isAllowed { $0.isLowPower = true })
        XCTAssertFalse(isAllowed { $0.isKeepable = false }, "an unlisted comic, or the person's own")
        XCTAssertFalse(isAllowed { $0.isGlance = true }, "Look inside")
        XCTAssertFalse(isAllowed { $0.isDownloading = true })
        XCTAssertFalse(isAllowed { $0.isInFront = false }, "in the background, or under another comic")
    }

    func testInTheBackgroundOnlyWhatIsOnThisDeviceIsGivenUp() {
        func givesUp(isPlaying: Bool = false, isKeepable: Bool = true, _ connection: ReadingConnection) -> Bool {
            ReadingAhead.givesUpPages(isPlaying: isPlaying, isKeepable: isKeepable, connection: connection)
        }
        XCTAssertTrue(givesUp(.unmetered))
        XCTAssertTrue(givesUp(.cellular))
        XCTAssertTrue(givesUp(.offline), "its pages are files on this device")
        XCTAssertFalse(givesUp(.lowData), "the smaller files are never kept")
        XCTAssertFalse(givesUp(isKeepable: false, .unmetered), "its links may have run out by the return")
        XCTAssertFalse(givesUp(isKeepable: false, .cellular), "each look at another app would download them again")
        XCTAssertFalse(givesUp(isKeepable: false, .lowData))
        XCTAssertFalse(givesUp(isKeepable: false, .offline), "the person's own comic, on a plane")
        XCTAssertFalse(givesUp(isPlaying: true, .unmetered))
    }

    func testTheRestFollowsTwoTurnsOrAStay() {
        var ahead = ReadingAhead()
        XCTAssertFalse(ahead.goesOn)
        ahead.turned()
        XCTAssertFalse(ahead.goesOn)
        ahead.turned()
        XCTAssertTrue(ahead.goesOn)

        ahead = ReadingAhead()
        ahead.stayed()
        XCTAssertTrue(ahead.goesOn)

        // Another edition is read from the start again, whatever the one before had.
        ahead.opened()
        XCTAssertFalse(ahead.goesOn)
        ahead.turned()
        XCTAssertFalse(ahead.goesOn)
    }

    // MARK: Which

    func testTheNextPagesComeFirstAndThenTheOnesBefore() {
        var ahead = ReadingAhead()
        XCTAssertEqual(ahead.pages(of: 12, shown: 5..<6), [6, 7, 8, 9])
        XCTAssertEqual(ahead.pages(of: 12, shown: 10..<12), [])
        ahead.stayed()
        XCTAssertEqual(ahead.pages(of: 10, shown: 5..<6), [6, 7, 8, 9, 5, 4, 3, 2, 1, 0])
        XCTAssertEqual(ahead.pages(of: 8, shown: 3..<5), [5, 6, 7, 3, 4, 2, 1, 0], "two facing pages")
        XCTAssertEqual(ahead.pages(of: 4, shown: 0..<0), [3, 2, 1, 0], "on the End card everything is before")
        XCTAssertEqual(ahead.pages(of: 0, shown: 0..<0), [])
    }

    func testOneFileAfterTheOtherAndWhatFailsOnceMoreAtTheEnd() {
        let order = (0..<4).map(url)
        var files = FilesAhead()
        var asked: [URL] = []
        while let next = files.next(in: order) {
            asked.append(next)
            files.ended(next, next == url(1) ? .failed : .here)
        }
        XCTAssertEqual(asked, [url(0), url(1), url(2), url(3), url(1)])
        XCTAssertFalse(files.isOver)
        XCTAssertNil(files.next(in: order), "It does not go round.")
    }

    func testTheOrderFollowsThePageAndNothingIsAskedForTwice() {
        var files = FilesAhead()
        XCTAssertEqual(files.next(in: [url(1), url(2), url(3)]), url(1))
        files.ended(url(1), .here)
        // The person went on to page 5 meanwhile.
        XCTAssertEqual(files.next(in: [url(6), url(5), url(1)]), url(6))
        files.ended(url(6), .here)
        files.ended(url(5), .here)
        XCTAssertNil(files.next(in: [url(6), url(5), url(1)]))
    }

    func testAFileThatGaveWayIsStillNext() {
        var files = FilesAhead()
        for _ in 0..<5 { files.ended(url(1), .gaveWay) }
        XCTAssertEqual(files.next(in: [url(1), url(2)]), url(1))
        XCTAssertTrue(FilesAhead.waits(after: .gaveWay))
        XCTAssertFalse(FilesAhead.waits(after: .here))
    }

    func testItStopsWhereMoreWouldBeInVain() {
        var files = FilesAhead()
        files.ended(url(1), .full)
        XCTAssertTrue(files.isOver)
        XCTAssertFalse(files.isWorthATurn, "The comic does not get smaller.")
        XCTAssertNil(files.next(in: [url(2)]))

        files = FilesAhead()
        files.ended(url(1), .notNow)
        XCTAssertTrue(files.isOver && files.isWorthATurn)

        // Pages that are not there are passed over, but not a whole comic of them.
        files = FilesAhead()
        for page in 0..<7 { files.ended(url(page), .failed) }
        XCTAssertFalse(files.isOver)
        files.ended(url(7), .here)
        for page in 8..<15 { files.ended(url(page), .failed) }
        XCTAssertFalse(files.isOver)
        files.ended(url(15), .failed)
        XCTAssertTrue(files.isOver && files.isWorthATurn)
        // Nobody answers.
        files = FilesAhead()
        files.ended(url(0), .unanswered)
        files.ended(url(1), .unanswered)
        files.ended(url(2), .here)
        files.ended(url(3), .unanswered)
        files.ended(url(4), .unanswered)
        XCTAssertFalse(files.isOver)
        files.ended(url(5), .unanswered)
        XCTAssertTrue(files.isOver && files.isWorthATurn)
    }

    func testAfterGivingUpTheNextTurnTriesAgainOnce() {
        var ahead = ReadingAhead()
        ahead.stayed()
        let round = ahead.round
        ahead.turned()
        XCTAssertEqual(ahead.round, round, "A turn alone starts nothing again: the work goes on beside it.")
        ahead.gaveUp()
        XCTAssertEqual(ahead.round, round)
        ahead.turned()
        ahead.turned()
        XCTAssertEqual(ahead.round, round + 1)
        XCTAssertTrue(ahead.goesOn)
    }

    // MARK: The reader's own files go first

    private actor Log {
        private(set) var lines: [String] = []
        func add(_ line: String) { lines.append(line) }
        /// Waits for a line that another task writes.
        func has(_ line: String) async -> Bool {
            for _ in 0..<2_000 where !lines.contains(line) { try? await Task.sleep(nanoseconds: 1_000_000) }
            return lines.contains(line)
        }
    }

    func testAFileOnItsWayGivesWayToThePage() async throws {
        let gate = ReaderComesFirst()
        let log = Log()
        let later = Task {
            try await gate.later {
                await log.add("ahead")
                try await Task.sleep(nanoseconds: 60_000_000_000)
                return Data([1])
            }
        }
        let isUnderWay = await log.has("ahead")
        XCTAssertTrue(isUnderWay)
        let page = try await gate.now { Data([2]) }
        XCTAssertEqual(page, Data([2]))
        let given = try await later.value
        XCTAssertNil(given, "It is asked for again; it has not failed.")
        let again = try await gate.later { Data([1]) }
        XCTAssertEqual(again, Data([1]))
    }

    func testNothingIsFetchedAheadWhileThePageIsOnItsWay() async throws {
        let gate = ReaderComesFirst()
        let log = Log()
        let page = Task {
            try await gate.now {
                await log.add("page")
                while await !log.lines.contains("go") { try await Task.sleep(nanoseconds: 1_000_000) }
                return Data([2])
            }
        }
        let isUnderWay = await log.has("page")
        XCTAssertTrue(isUnderWay)
        let later = Task {
            try await gate.later {
                await log.add("ahead")
                return Data([1])
            }
        }
        try await Task.sleep(nanoseconds: 20_000_000)
        await log.add("go")
        let given = try await later.value
        XCTAssertNil(given)
        _ = try await page.value
        let lines = await log.lines
        XCTAssertEqual(lines, ["page", "go"])
    }

    func testAFileThatFailsOrIsStoppedHasNotGivenWay() async throws {
        struct Broken: Error {}
        let gate = ReaderComesFirst()
        do {
            _ = try await gate.later { throw Broken() }
            XCTFail("It has to fail.")
        } catch {
            XCTAssertTrue(error is Broken)
        }
        let log = Log()
        let later = Task {
            try await gate.later {
                await log.add("ahead")
                try await Task.sleep(nanoseconds: 60_000_000_000)
                return Data()
            }
        }
        let isUnderWay = await log.has("ahead")
        XCTAssertTrue(isUnderWay)
        later.cancel()
        do {
            _ = try await later.value
            XCTFail("The reader has closed.")
        } catch {
            XCTAssertTrue(PageLoadProblem.isCancellation(error))
        }
    }
}
