import Foundation
import XCTest
@testable import ComicKit

/// What Spotlight holds after each thing that puts a comic in or takes it away, also when the app was closed half-way.
final class SpotlightKeeperTests: XCTestCase {
    private struct Closed: Error {}

    /// Spotlight as the app sees it: it takes what it is given and cannot be asked what it has.
    private actor FakeSpotlight: SpotlightIndexing {
        private(set) var entries: [String: SpotlightEntry] = [:]
        private(set) var calls: [String] = []
        /// The app is closed at this call from now: before Spotlight heard of it, or right after it did it.
        private var closing: (call: Int, isDone: Bool)?
        private var cancelsNextPut = false

        func close(atCall call: Int, isDone: Bool) { closing = (call, isDone) }
        func cancelNextPut() { cancelsNextPut = true }
        func forgetCalls() { calls = [] }
        func plant(_ comic: FindableComic) { entries[comic.id] = SpotlightEntry(comic: comic, cover: nil) }

        var titles: [String] { entries.values.map(\.comic.title).sorted() }

        private func take(_ call: String, _ change: () -> Void) throws {
            calls.append(call)
            guard let closing else { return change() }
            guard closing.call > 0 else {
                if closing.isDone { change() }
                throw Closed()
            }
            self.closing = (closing.call - 1, closing.isDone)
            change()
        }

        func put(_ new: [SpotlightEntry]) throws {
            try take("put \(new.count)") { for entry in new { entries[entry.comic.id] = entry } }
            if cancelsNextPut {
                cancelsNextPut = false
                withUnsafeCurrentTask { $0?.cancel() }
            }
        }

        func remove(ids: [String]) throws {
            try take("remove \(ids.count)") { for id in ids { entries[id] = nil } }
        }

        func remove(shelves: [FindableComic.Shelf]) throws {
            try take("clear " + shelves.map(\.rawValue).joined(separator: ",")) {
                entries = entries.filter { !shelves.contains($0.value.comic.shelf) }
            }
        }

        func removeEverything() throws {
            try take("clear all") { entries = [:] }
        }
    }

    private final class Covers: @unchecked Sendable {
        private let lock = NSLock()
        private var kept: Set<String> = []

        func keep(_ comic: FindableComic) {
            lock.lock()
            kept.insert(comic.id)
            lock.unlock()
        }

        func cover(of comic: FindableComic) -> Data? {
            lock.lock()
            defer { lock.unlock() }
            return kept.contains(comic.id) ? Data("cover".utf8) : nil
        }
    }

    private let mira = "11111111-2222-4333-8444-555555555555"
    private let theo = "99999999-2222-4333-8444-555555555555"
    private var folder = URL(fileURLWithPath: "/")
    private var spotlight = FakeSpotlight()
    private var covers = Covers()

    override func setUpWithError() throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("spotlight-" + UUID().uuidString)
        spotlight = FakeSpotlight()
        covers = Covers()
    }

    override func tearDown() {
        try? FileManager.default.removeItem(at: folder)
    }

    private var file: SpotlightLedgerFile { SpotlightLedgerFile(folder: folder) }

    /// The app as it is after a launch.
    private func launch() -> SpotlightKeeper {
        let covers = covers
        return SpotlightKeeper(index: spotlight, file: file) { covers.cover(of: $0) }
    }

    private func original(_ number: Int, _ title: String = "An Original") -> FindableComic {
        FindableComic(LibrarySamples.comic(number, title, isOriginal: true), on: .originals)
    }

    private func read(_ number: Int, _ title: String = "Read here", cover: Bool = false) -> FindableComic {
        let comic = LibrarySamples.comic(number, title)
        return FindableComic(LibraryComic(id: comic.id, link: comic.link, title: title, rating: "PG", pages: 12,
                                          cover: cover ? URL(string: "https://example.com/\(number).webp") : nil), on: .read)
    }

    private func own(_ number: Int, _ title: String) throws -> FindableComic {
        let id = String(format: "00000000-0000-4000-8000-%012d", number)
        return try XCTUnwrap(FindableComic(MyComic(id: id, name: title, updatedAt: Date(timeIntervalSince1970: 0))))
    }

    private func wish(_ comics: [FindableComic], _ person: String? = nil, knowsOwn: Bool = true) -> SpotlightKeeper.Wish {
        SpotlightKeeper.Wish(comics: comics, person: person, knowsOwn: knowsOwn)
    }

    private func assertHolds(_ titles: [String], _ message: String = "", file: StaticString = #filePath,
                             line: UInt = #line) async {
        let held = await spotlight.titles
        XCTAssertEqual(held, titles.sorted(), message, file: file, line: line)
    }

    private func calls(during round: () async -> Void) async -> [String] {
        await spotlight.forgetCalls()
        await round()
        return await spotlight.calls
    }

    // MARK: Coming and going

    func testTheFirstLaunchEmptiesSpotlightAndFillsIt() async {
        await spotlight.plant(read(9, "From an older version"))
        let done = await launch().bring(wish([original(1, "Fox"), read(2, "Tide")]))
        XCTAssertTrue(done)
        await assertHolds(["Fox", "Tide"])
    }

    func testNothingIsPutInTwice() async {
        let keeper = launch()
        let comics = [original(1), read(2)]
        _ = await keeper.bring(wish(comics))
        let again = await calls { _ = await keeper.bring(wish(comics)) }
        XCTAssertEqual(again, [])
        let changed = await calls { _ = await keeper.bring(wish([original(1), read(2, "A new title")])) }
        XCTAssertEqual(changed, ["put 1"])
        // A new launch sees to the shelves that should be empty, and adds nothing that is there.
        let next = await calls { _ = await launch().bring(wish([original(1), read(2, "A new title")])) }
        XCTAssertEqual(next, ["clear own"])
    }

    func testAHiddenOrWithdrawnComicLeavesAlone() async {
        let keeper = launch()
        _ = await keeper.bring(wish([original(1, "Fox"), read(2, "Tide"), read(3, "Hills")]))
        let calls = await calls { _ = await keeper.bring(wish([original(1, "Fox"), read(3, "Hills")])) }
        XCTAssertEqual(calls, ["remove 1"])
        await assertHolds(["Fox", "Hills"])
    }

    func testClearingTheReadingHistoryTakesTheWholeShelf() async throws {
        let keeper = launch()
        let mine = try own(1, "Night Market")
        _ = await keeper.bring(wish([original(1, "Fox"), read(2, "Tide"), mine], mira))
        let calls = await calls { _ = await keeper.bring(wish([original(1, "Fox"), mine], mira)) }
        XCTAssertEqual(calls, ["clear read"])
        await assertHolds(["Fox", "Night Market"])
    }

    func testSigningOutTakesTheOwnComicsAndNothingElse() async throws {
        let keeper = launch()
        let mine = try own(1, "Night Market")
        _ = await keeper.bring(wish([original(1, "Fox"), read(2, "Tide"), mine], mira))
        await assertHolds(["Fox", "Night Market", "Tide"])
        let calls = await calls { _ = await keeper.bring(wish([original(1, "Fox"), read(2, "Tide"), mine])) }
        XCTAssertEqual(calls, ["clear own"], "Also when their comics are still named by mistake.")
        await assertHolds(["Fox", "Tide"])
    }

    func testAnotherPersonNeverSeesTheComicsOfTheOneBefore() async throws {
        _ = await launch().bring(wish([try own(1, "Mira's")], mira))
        // Theo's list is not on the device yet.
        _ = await launch().bring(wish([], theo, knowsOwn: false))
        await assertHolds([])
        _ = await launch().bring(wish([try own(2, "Theo's")], theo))
        await assertHolds(["Theo's"])
    }

    func testAListThatIsNotHereYetTakesNothingFromTheSamePerson() async throws {
        _ = await launch().bring(wish([original(1, "Fox"), try own(1, "Night Market")], mira))
        _ = await launch().bring(wish([original(1, "Fox")], mira, knowsOwn: false))
        await assertHolds(["Fox", "Night Market"])
        _ = await launch().bring(wish([original(1, "Fox")], mira))
        await assertHolds(["Fox"], "The list is here, and empty.")
    }

    // MARK: Closed half-way

    /// The app is closed at each call in turn, before and after Spotlight did what it was asked; the next launch leaves
    /// exactly what should be there.
    func testTheNextLaunchMakesGoodWhatWasLeftHalfDone() async throws {
        let before = wish([original(1, "Fox"), read(2, "Tide"), read(3, "Hills"), try own(1, "Mira's")], mira)
        let afterwards = [
            wish([original(1, "Fox"), read(2, "Tide"), read(3, "Hills")]),
            wish([original(1, "Fox"), read(3, "Hills"), try own(2, "Theo's")], theo),
            wish([original(1, "Fox"), try own(1, "Mira's")], mira),
            wish([original(1, "The fox"), read(4, "Lanterns")])
        ]
        for (number, after) in afterwards.enumerated() {
            for isDone in [false, true] {
                for call in 0..<6 {
                    let name = "change \(number), call \(call), done \(isDone)"
                    try? FileManager.default.removeItem(at: folder)
                    spotlight = FakeSpotlight()
                    let keeper = launch()
                    _ = await keeper.bring(before)
                    await spotlight.close(atCall: call, isDone: isDone)
                    _ = await keeper.bring(after)
                    let written = Set(file.read()?.entries.keys.map { $0 } ?? [])
                    let held = Set(await spotlight.entries.keys)
                    XCTAssertTrue(held.isSubset(of: written), "The ledger knows all that may be there: " + name)
                    await spotlight.close(atCall: .max, isDone: true)
                    let done = await launch().bring(after)
                    XCTAssertTrue(done, name)
                    await assertHolds(after.comics.map(\.title), name)
                }
            }
        }
    }

    func testTheFirstFillingGoesOnWhereItWasClosed() async {
        let comics = (1...45).map { read($0, "Comic \($0)") }
        await spotlight.close(atCall: 2, isDone: false)
        let first = await launch().bring(wish(comics))
        XCTAssertFalse(first)
        await spotlight.close(atCall: .max, isDone: true)
        let done = await launch().bring(wish(comics))
        XCTAssertTrue(done)
        await assertHolds(comics.map(\.title))
    }

    func testANewerWishCutsInBeforeMoreIsAdded() async {
        let comics = (1...45).map { read($0, "Comic \($0)") }
        let keeper = launch()
        await spotlight.cancelNextPut()
        let wish = wish(comics)
        let done = await Task { await keeper.bring(wish) }.value
        XCTAssertFalse(done)
        let held = await spotlight.entries.count
        XCTAssertEqual(held, 20)
        _ = await keeper.bring(self.wish([read(1, "Comic 1")]))
        await assertHolds(["Comic 1"])
    }

    func testSigningOutWhileCoversAreReadAddsNothing() async throws {
        let keeper = SpotlightKeeper(index: spotlight, file: file) { _ in
            withUnsafeCurrentTask { $0?.cancel() }
            return nil
        }
        let wish = wish([try own(1, "Night Market"), try own(2, "Lanterns")], mira)
        let done = await Task { await keeper.bring(wish) }.value
        XCTAssertFalse(done)
        let calls = await spotlight.calls
        XCTAssertFalse(calls.contains { $0.hasPrefix("put") }, "\(calls)")
    }

    // MARK: The ledger

    func testALostOrStrangeLedgerStartsAgain() async throws {
        let comics = [original(1, "Fox")]
        _ = await launch().bring(wish(comics))
        await spotlight.plant(read(9, "Left behind"))
        for file in try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil) {
            try Data("{}".utf8).write(to: file)
        }
        _ = await launch().bring(wish(comics))
        await assertHolds(["Fox"])
    }

    /// Before the first unlock after a restart, the ledger can be neither read nor written.
    func testSpotlightStaysAsItIsWhileTheDiskCannotBeWritten() async throws {
        let comics = [original(1, "Fox"), read(2, "Tide")]
        _ = await launch().bring(wish(comics))
        let elsewhere = folder.appendingPathExtension("locked")
        try FileManager.default.moveItem(at: folder, to: elsewhere)
        // A file where the folder belongs: nothing can be read from it or written into it.
        try Data().write(to: folder)
        let keeper = launch()
        let calls = await calls { _ = await keeper.bring(wish(comics)) }
        XCTAssertEqual(calls, [])
        await assertHolds(["Fox", "Tide"])
        try FileManager.default.removeItem(at: folder)
        try FileManager.default.moveItem(at: elsewhere, to: folder)
        let done = await keeper.bring(wish(comics))
        XCTAssertTrue(done)
        await assertHolds(["Fox", "Tide"])
    }

    func testSpotlightThatLostItsEntriesIsFilledAgainAtMostThreeTimesALaunch() async {
        let keeper = launch()
        let comics = [original(1, "Fox"), read(2, "Tide")]
        _ = await keeper.bring(wish(comics))
        for round in 1...4 {
            await spotlight.forgetCalls()
            file.askToStartAgain()
            _ = await keeper.bring(wish(comics))
            let calls = await spotlight.calls
            XCTAssertEqual(calls.first, round < 4 ? "clear all" : nil, "Round \(round)")
        }
        await assertHolds(["Fox", "Tide"])
        // What was asked and not done is still asked at the next launch.
        let next = await calls { _ = await launch().bring(wish(comics)) }
        XCTAssertEqual(next.first, "clear all")
    }

    func testTheLedgerHoldsNoTitlesAndNoAccount() async throws {
        _ = await launch().bring(wish([original(1, "Fox"), try own(1, "Night Market")], mira))
        let files = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
        let text = try files.map { try String(contentsOf: $0, encoding: .utf8) }.joined()
        XCTAssertFalse(text.isEmpty)
        for word in ["Fox", "Night Market", mira] { XCTAssertFalse(text.contains(word), word) }
    }

    // MARK: Covers

    func testACoverThatArrivesLaterIsAdded() async {
        let comic = read(1, "Tide", cover: true)
        let keeper = launch()
        _ = await keeper.bring(wish([comic, read(2, "No cover")]))
        let without = await spotlight.entries[comic.id]
        XCTAssertNil(without?.cover)
        covers.keep(comic)
        let calls = await calls { _ = await keeper.bring(wish([comic, read(2, "No cover")])) }
        XCTAssertEqual(calls, ["put 1"])
        let with = await spotlight.entries[comic.id]
        XCTAssertNotNil(with?.cover)
        let again = await self.calls { _ = await keeper.bring(wish([comic, read(2, "No cover")])) }
        XCTAssertEqual(again, [])
    }

    func testWhatIsShownDecidesWhetherAnEntryIsNew() throws {
        XCTAssertEqual(read(1).fingerprint, read(1).fingerprint)
        XCTAssertNotEqual(read(1).fingerprint, read(1, "Another").fingerprint)
        XCTAssertNotEqual(read(1).fingerprint, read(1, cover: true).fingerprint)
        XCTAssertNotEqual(StableHash.of(["ab", "c"]), StableHash.of(["a", "bc"]))
        XCTAssertEqual(StableHash.of(["a"]), 0x089b_c907_b544_c769, "The same in every launch and every version.")
    }
}
