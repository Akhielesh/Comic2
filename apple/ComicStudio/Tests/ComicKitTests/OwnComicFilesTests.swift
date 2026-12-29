import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import ComicKit

/// Who may ask the server for new links, and how often.
final class OwnComicFilesTests: XCTestCase {
    private typealias Fixture = OwnComicFixture

    private struct Reader {
        let files: OwnComicFiles
        let storage = StorageStub()
        let server: RenewalStub
        let clock = HandClock()
        let permit: OwnReadingPermit

        init(_ server: RenewalStub = RenewalStub()) {
            self.server = server
            let clock = clock
            permit = OwnReadingPermit(now: { clock.now })
            files = OwnComicFiles(transport: storage, permit: permit, now: { clock.now },
                                  ask: { try await server.ask($0) }, hear: { server.hear($0) })
        }

        /// The person turns to a page, or taps Try again on it.
        func turn(to pages: Int...) {
            permit.show(Set(pages.map(OwnComicFixture.file)))
            permit.give()
        }

        func picture(_ page: Int) async -> (any Error)? { await failure(of: OwnComicFixture.file(page)) }

        private func failure(of file: OwnComicFile) async -> (any Error)? {
            do {
                _ = try await files.picture(file)
                return nil
            } catch {
                return error
            }
        }
    }

    private func reader(_ server: RenewalStub = RenewalStub(), files: [Int] = [1, 2]) async throws -> Reader {
        let reader = Reader(server)
        await reader.files.open(try Fixture.manifest(files: files.map(Fixture.file)))
        return reader
    }

    func testAFreshLinkNeedsNobody() async throws {
        let reader = try await reader()
        let failure = await reader.picture(1)
        XCTAssertNil(failure)
        XCTAssertEqual(reader.server.count, 0)
        let sent = try XCTUnwrap(reader.storage.requests.first)
        XCTAssertEqual(sent.url?.absoluteString, Fixture.link(Fixture.file(1)))
        XCTAssertNil(sent.value(forHTTPHeaderField: "Authorization"), "The link is enough.")
    }

    func testAStaleLinkWithoutAPermitAsksNobody() async throws {
        let reader = try await reader()
        reader.permit.show([Fixture.file(1)])
        reader.clock.move(by: 121)
        for _ in 0..<5 {
            let failure = await reader.picture(1)
            XCTAssertTrue(failure is OwnComicFiles.NoLink)
        }
        XCTAssertEqual(reader.server.count, 0)
        XCTAssertTrue(reader.storage.requests.isEmpty)
    }

    func testAPageThatIsOnlyMadeReadyDoesNotSpendThePermit() async throws {
        let reader = try await reader()
        reader.clock.move(by: 121)
        reader.turn(to: 1)
        let ahead = await reader.picture(2)
        XCTAssertTrue(ahead is OwnComicFiles.NoLink)
        XCTAssertEqual(reader.server.count, 0)
        let shown = await reader.picture(1)
        XCTAssertNil(shown)
        XCTAssertEqual(reader.server.count, 1)
        // The new links are there for it as well, and the reader hears of them.
        XCTAssertEqual(reader.server.renewals, 1)
        let later = await reader.picture(2)
        XCTAssertNil(later)
        XCTAssertEqual(reader.server.count, 1)
    }

    func testEverybodyWhoWaitsSharesOneRequest() async throws {
        let pages = Array(1...10)
        let server = RenewalStub { try Fixture.manifest(files: pages.map(Fixture.file), round: $0) }
        let reader = try await reader(server, files: pages)
        reader.clock.move(by: 300)
        reader.permit.show(Set(pages.map(Fixture.file)))
        reader.permit.give()
        await withTaskGroup(of: Bool.self) { group in
            for page in pages { group.addTask { await reader.picture(page) == nil } }
            for await hasCome in group { XCTAssertTrue(hasCome) }
        }
        XCTAssertEqual(server.count, 1)
        XCTAssertEqual(reader.storage.requests.count, 10)
        XCTAssertTrue(server.news.isEmpty, "It is the same comic.")
    }

    func testARefusedLinkAsksOnceMoreAndThenFailsItsPageOnly() async throws {
        let reader = try await reader()
        reader.storage.refuse(Fixture.file(1), round: 1)
        reader.storage.refuse(Fixture.file(1), round: 2, status: 404)
        reader.turn(to: 1)
        let failure = await reader.picture(1)
        XCTAssertTrue(failure is OwnComicFiles.NoLink)
        XCTAssertEqual(reader.server.count, 1)
        let other = await reader.picture(2)
        XCTAssertNil(other)
        XCTAssertEqual(reader.storage.requests.count, 3)
        XCTAssertTrue(reader.server.news.isEmpty)

        // Try again may always ask once more.
        reader.turn(to: 1)
        let again = await reader.picture(1)
        XCTAssertNil(again)
        XCTAssertEqual(reader.server.count, 2)
    }

    func testARefusedPageLeftOnScreenAsksOnce() async throws {
        let reader = try await reader()
        for round in 1...9 { reader.storage.refuse(Fixture.file(1), round: round) }
        reader.turn(to: 1)
        // The reader's own tries: after a moment, after 1, 2, 4, 8 and 15 seconds, and when a connection is back.
        for wait in [0, 0.7, 1, 2, 4, 8, 15, 30] {
            reader.clock.move(by: wait)
            let failure = await reader.picture(1)
            XCTAssertNotNil(failure)
        }
        XCTAssertEqual(reader.server.count, 1)
        XCTAssertEqual(reader.storage.requests.count, 2, "A link that was refused is not tried again.")
    }

    func testALinkThatDidNotComeIsAskedForWithTryAgain() async throws {
        let server = RenewalStub { try Fixture.manifest(files: [Fixture.file(1), Fixture.file(2)], round: $0) }
        let reader = try await reader(server, files: [1])
        reader.clock.move(by: 5)
        reader.permit.show([Fixture.file(2)])
        let before = await reader.picture(2)
        XCTAssertTrue(before is OwnComicFiles.NoLink)
        XCTAssertEqual(server.count, 0)
        reader.turn(to: 2)
        let after = await reader.picture(2)
        XCTAssertNil(after)
        XCTAssertEqual(server.count, 1)
    }

    func testAPassingFailureOfTheStorageAsksForNoNewLinks() async throws {
        let reader = try await reader()
        reader.storage.refuse(Fixture.file(1), round: 1, status: 503)
        reader.turn(to: 1)
        let busy = await reader.picture(1)
        XCTAssertEqual((busy as? APIFailure)?.status, 503)
        reader.storage.fail(.notConnectedToInternet)
        let offline = await reader.picture(1)
        XCTAssertEqual(offline.map(PageLoadProblem.init), .offline)
        XCTAssertEqual(reader.server.count, 0)
    }

    func testAFailedRenewalFailsWhoWaitsAndIsTold() async throws {
        let server = RenewalStub { _ in throw APIFailure(status: 404, code: "NOT_FOUND") }
        let reader = try await reader(server)
        reader.clock.move(by: 121)
        reader.turn(to: 1)
        let failure = await reader.picture(1)
        XCTAssertEqual((failure as? APIFailure)?.status, 404)
        guard case .failed(let outcome)? = server.news.first else { return XCTFail("The reader has to hear of it.") }
        XCTAssertEqual(outcome, .notFound)
        XCTAssertEqual(server.renewals, 0)
        let next = await reader.picture(1)
        XCTAssertTrue(next is OwnComicFiles.NoLink, "The permit is spent.")
        XCTAssertEqual(server.count, 1)
    }

    func testAnotherVersionIsTold() async throws {
        let server = RenewalStub { try Fixture.manifest(version: "ffeeddccbbaa9988", round: $0) }
        let reader = try await reader(server)
        reader.clock.move(by: 121)
        reader.turn(to: 1)
        let failure = await reader.picture(1)
        XCTAssertNil(failure)
        guard case .changed(let manifest)? = server.news.first else { return XCTFail("The comic has changed.") }
        XCTAssertEqual(manifest.version, "ffeeddccbbaa9988")
        reader.clock.move(by: 121)
        reader.turn(to: 1)
        _ = await reader.picture(1)
        XCTAssertEqual(server.news.count, 1, "It is told once.")
        XCTAssertEqual(server.renewals, 2)
    }

    func testAnUnknownFormLeavesTheOpenBook() async throws {
        let server = RenewalStub { _ in nil }
        let reader = try await reader(server)
        reader.clock.move(by: 121)
        reader.turn(to: 1)
        let failure = await reader.picture(1)
        XCTAssertTrue(failure is OwnComicFiles.NoLink)
        XCTAssertTrue(server.news.isEmpty)
    }

    func testAPageTurnedAwayDoesNotEndWhatTheOthersWaitFor() async throws {
        let reader = try await reader()
        reader.clock.move(by: 121)
        reader.turn(to: 1, 2)
        async let first = reader.picture(1)
        let turnedAway = Task { await reader.picture(2) }
        try await Task.sleep(nanoseconds: 5_000_000)
        turnedAway.cancel()
        let failure = await first
        XCTAssertNil(failure)
        XCTAssertEqual(reader.server.count, 1)
    }

    func testAClosedReaderFetchesNothingMore() async throws {
        let reader = try await reader()
        reader.clock.move(by: 121)
        reader.turn(to: 1)
        async let waiting = reader.picture(1)
        try await Task.sleep(nanoseconds: 5_000_000)
        await reader.files.close()
        let failure = await waiting
        XCTAssertNotNil(failure)
        await reader.files.open(try Fixture.manifest())
        let later = await reader.picture(1)
        XCTAssertTrue(later is CancellationError)
        XCTAssertTrue(reader.storage.requests.isEmpty)
        XCTAssertTrue(reader.server.news.isEmpty)
    }
}
