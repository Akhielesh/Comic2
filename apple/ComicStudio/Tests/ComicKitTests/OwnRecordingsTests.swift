import Foundation
import XCTest
@testable import ComicKit

/// The recordings of the person's own comic while Read to me is on.
final class OwnRecordingsTests: XCTestCase {
    private typealias Fixture = OwnComicFixture

    /// A comic with page 1 and `lines` recordings. It was opened without the recordings' links.
    private struct Reader {
        let files: OwnComicFiles
        let storage = StorageStub()
        let server: RenewalStub
        let clock = HandClock()
        let permit: OwnReadingPermit
        let lines: [OwnComicFile]

        init(lines count: Int, bytes: Int = 200) async throws {
            let lines = (1...count).map(OwnComicFixture.recording)
            self.lines = lines
            let server = RenewalStub { try OwnComicFixture.manifest(files: [OwnComicFixture.file(1)] + lines, round: $0) }
            self.server = server
            let clock = clock
            permit = OwnReadingPermit(now: { clock.now })
            files = OwnComicFiles(transport: storage, permit: permit, now: { clock.now },
                                  ask: { try await server.ask($0) }, hear: { server.hear($0) })
            for line in lines { storage.hold(line, OwnRecordingsTests.wave(bytes)) }
            await files.open(try OwnComicFixture.manifest(files: [OwnComicFixture.file(1)]))
        }

        func hear(from line: Int, isMetered: Bool = false, edition: String = "en") {
            permit.listen(to: OwnListening(edition: edition, files: Array(lines[(line - 1)...]), isMetered: isMetered))
        }

        func recording(_ line: Int) async -> (any Error)? {
            do {
                _ = try await files.recording(lines[line - 1])
                return nil
            } catch {
                return error
            }
        }

        var fetched: Set<String> {
            Set(storage.requests.compactMap { $0.url?.lastPathComponent }.filter { $0.hasPrefix("audio-") })
        }

        /// Until nothing more is fetched: looked at more than once, because a busy machine stands still for a moment too.
        func settle() async throws {
            var (last, quiet) = (-1, 0)
            while quiet < 4 {
                quiet = last == storage.requests.count ? quiet + 1 : 0
                last = storage.requests.count
                try await Task.sleep(nanoseconds: 30_000_000)
            }
        }
    }

    private static func wave(_ bytes: Int) -> Data {
        var data = Data("RIFF....WAVE".utf8)
        data.append(Data(count: max(0, bytes - data.count)))
        return data
    }

    func testPlayAsksOnceForTheEditionAndFetchesAllOfIt() async throws {
        let reader = try await Reader(lines: 40)
        reader.hear(from: 1)
        await reader.files.fetchAhead()
        let failure = await reader.recording(1)
        XCTAssertNil(failure)
        try await reader.settle()
        XCTAssertEqual(reader.server.editions, ["en"])
        XCTAssertEqual(reader.fetched.count, 40)
        XCTAssertEqual(reader.storage.requests.count, 40, "Each one comes once.")
        reader.clock.move(by: 600)
        let later = await reader.recording(40)
        XCTAssertNil(later)
        XCTAssertEqual(reader.server.count, 1, "What is here needs no link.")
    }

    func testAMeteredConnectionStaysTwentyLinesAheadAndFetchesAgainAtTen() async throws {
        let reader = try await Reader(lines: 60)
        reader.hear(from: 1, isMetered: true)
        await reader.files.fetchAhead()
        try await reader.settle()
        XCTAssertEqual(reader.fetched.count, 20)
        for line in 2...11 {
            reader.hear(from: line, isMetered: true)
            await reader.files.fetchAhead()
        }
        try await reader.settle()
        XCTAssertEqual(reader.fetched.count, 20, "Ten are left.")
        reader.hear(from: 12, isMetered: true)
        await reader.files.fetchAhead()
        try await reader.settle()
        XCTAssertEqual(reader.fetched.count, 31)
        XCTAssertEqual(reader.server.count, 1)
    }

    func testOldLinksAreRenewedOnceAndNotAgainForAMinuteAfterAFailure() async throws {
        let reader = try await Reader(lines: 6)
        reader.hear(from: 1)
        let first = await reader.recording(1)
        XCTAssertNil(first)
        reader.clock.move(by: 119)
        let fresh = await reader.recording(2)
        XCTAssertNil(fresh)
        XCTAssertEqual(reader.server.count, 1)
        reader.clock.move(by: 1)
        let renewed = await reader.recording(3)
        XCTAssertNil(renewed)
        XCTAssertEqual(reader.server.count, 2)

        reader.server.answers { _ in throw APIFailure(status: 503) }
        reader.clock.move(by: 120)
        for line in [4, 5, 6, 4] {
            let failure = await reader.recording(line)
            XCTAssertNotNil(failure)
            reader.clock.move(by: 10)
        }
        XCTAssertEqual(reader.server.count, 3, "The device's voice reads meanwhile.")
        reader.clock.move(by: 21)
        _ = await reader.recording(4)
        XCTAssertEqual(reader.server.count, 4)
    }

    func testARefusedRecordingAsksOnceAndThenOnlyItsLineGoesWithout() async throws {
        let reader = try await Reader(lines: 3)
        reader.hear(from: 1)
        for round in 1...5 { reader.storage.refuse(reader.lines[1], round: round) }
        let first = await reader.recording(1)
        XCTAssertNil(first)
        let second = await reader.recording(2)
        XCTAssertTrue(second is OwnComicFiles.NoLink)
        XCTAssertEqual(reader.server.count, 2)
        let again = await reader.recording(2)
        XCTAssertTrue(again is OwnComicFiles.NoLink)
        let third = await reader.recording(3)
        XCTAssertNil(third)
        XCTAssertEqual(reader.server.count, 2)
    }

    func testARecordingTheServerDidNotGiveIsNotAskedForLineByLine() async throws {
        let reader = try await Reader(lines: 4)
        let known = [Fixture.file(1), reader.lines[0]]
        reader.server.answers { try Fixture.manifest(files: known, round: $0) }
        reader.hear(from: 1)
        await reader.files.fetchAhead()
        for line in 2...4 {
            let failure = await reader.recording(line)
            XCTAssertTrue(failure is OwnComicFiles.NoLink)
        }
        try await reader.settle()
        XCTAssertEqual(reader.server.count, 1)
        XCTAssertEqual(reader.fetched.count, 1)
    }

    func testNobodyListeningAsksForNothing() async throws {
        let reader = try await Reader(lines: 2)
        await reader.files.fetchAhead()
        let failure = await reader.recording(1)
        XCTAssertTrue(failure is OwnComicFiles.NoLink)
        reader.hear(from: 1)
        reader.permit.listen(to: nil)
        await reader.files.fetchAhead()
        try await reader.settle()
        XCTAssertEqual(reader.server.count, 0)
        XCTAssertTrue(reader.storage.requests.isEmpty)
    }

    func testAPausedReadingFetchesNothingMoreAndAsksNobody() async throws {
        let reader = try await Reader(lines: 40)
        reader.hear(from: 1)
        let first = await reader.recording(1)
        XCTAssertNil(first)
        reader.storage.isSlow(true)
        await reader.files.fetchAhead()
        reader.permit.listen(to: nil)
        reader.storage.isSlow(false)
        try await reader.settle()
        XCTAssertLessThanOrEqual(reader.fetched.count, 4, "Only what was on its way still comes.")
        reader.clock.move(by: 300)
        await reader.files.fetchAhead()
        try await reader.settle()
        XCTAssertLessThanOrEqual(reader.fetched.count, 4)
        XCTAssertEqual(reader.server.count, 1)

        reader.hear(from: 1)
        await reader.files.fetchAhead()
        try await reader.settle()
        XCTAssertEqual(reader.fetched.count, 40)
        XCTAssertEqual(reader.server.count, 2)
    }

    func testPlayDuringARequestForAPageGetsItsOwnLinks() async throws {
        let reader = try await Reader(lines: 1)
        let (page, line) = (Fixture.file(1), reader.lines[0])
        // The first request is for the page only.
        reader.server.answers { try Fixture.manifest(files: $0 == 2 ? [page] : [page, line], round: $0) }
        reader.clock.move(by: 121)
        reader.permit.show([Fixture.file(1)])
        reader.permit.give()
        async let picture = reader.files.picture(page)
        try await Task.sleep(nanoseconds: 5_000_000)
        reader.hear(from: 1)
        let failure = await reader.recording(1)
        XCTAssertNil(failure)
        _ = try await picture
        XCTAssertEqual(reader.server.editions, [nil, "en"])
    }

    func testOnlyAWaveFileIsPlayed() async throws {
        let reader = try await Reader(lines: 2)
        reader.storage.hold(reader.lines[0], Data("<html></html>".utf8))
        reader.storage.hold(reader.lines[1], Self.wave(OwnComicFiles.largestRecording + 1))
        reader.hear(from: 1)
        for line in 1...2 {
            let failure = await reader.recording(line)
            XCTAssertTrue(failure is OwnComicFiles.NoLink)
        }
    }

    func testAMemoryWarningKeepsTheLineUnderWayAndTheNext() async throws {
        let reader = try await Reader(lines: 40)
        reader.hear(from: 5)
        await reader.files.fetchAhead()
        try await reader.settle()
        XCTAssertEqual(reader.storage.requests.count, 36)
        await reader.files.letGoOfRecordings()
        reader.clock.move(by: 300)
        for line in 5...6 {
            let failure = await reader.recording(line)
            XCTAssertNil(failure)
        }
        XCTAssertEqual(reader.storage.requests.count, 36)
        reader.hear(from: 6)
        await reader.files.fetchAhead()
        try await reader.settle()
        XCTAssertEqual(reader.storage.requests.count, 36 + 19, "From now on it keeps twenty lines.")
    }

    func testAClosedReaderKeepsNoRecording() async throws {
        let reader = try await Reader(lines: 3)
        reader.hear(from: 1)
        await reader.files.fetchAhead()
        await reader.files.close()
        let failure = await reader.recording(1)
        XCTAssertNotNil(failure)
        try await reader.settle()
        XCTAssertTrue(reader.storage.requests.isEmpty)
    }

    func testTheShelfLetsGoOfWhatWasHeardFirst() {
        let megabytes = 1024 * 1024
        let files = (1...10).map(Fixture.recording)
        let listening = OwnListening(edition: "en", files: Array(files[3...]), isMetered: false)
        var shelf = OwnRecordingShelf()
        for file in files[..<8] { XCTAssertTrue(shelf.keep(Data(count: 8 * megabytes), as: file, for: listening)) }
        XCTAssertEqual(shelf.bytes, OwnRecordingShelf.room)
        XCTAssertTrue(shelf.keep(Data(count: 8 * megabytes), as: files[8], for: listening))
        XCTAssertNil(shelf.recording(files[0]))
        XCTAssertNotNil(shelf.recording(files[1]))
        XCTAssertFalse(shelf.runsLow(for: listening, isShort: false))
        XCTAssertEqual(shelf.next(for: listening, isShort: false, except: { _ in false }), files[9])

        let long = (1...9).map(Fixture.recording)
        let start = OwnListening(edition: "en", files: long, isMetered: false)
        shelf.keepOnly([])
        XCTAssertEqual(shelf.bytes, 0)
        for file in long[..<8] { XCTAssertTrue(shelf.keep(Data(count: 8 * megabytes), as: file, for: start)) }
        XCTAssertNil(shelf.next(for: start, isShort: false, except: { _ in false }), "The rest waits until some are heard.")
        XCTAssertFalse(shelf.keep(Data(count: 8 * megabytes), as: long[8], for: start))
        XCTAssertNotNil(shelf.recording(long[0]))
        XCTAssertNil(shelf.recording(long[8]))
    }
}
