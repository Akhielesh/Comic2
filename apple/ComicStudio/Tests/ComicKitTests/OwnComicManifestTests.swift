#if DEBUG
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import ComicKit

final class OwnComicManifestTests: XCTestCase {
    private typealias Fixture = OwnComicFixture
    private let page = OwnComicFixture.file(1)

    // MARK: The answer

    func testTheAnswerIsReadAndAnotherFormIsForTheWeb() throws {
        let data = Fixture.answer(urls: [page.name: Fixture.link(page)])
        let manifest = try XCTUnwrap(OwnComicManifest(answer: data))
        XCTAssertEqual(manifest.version, "0011223344556677")
        XCTAssertEqual(manifest.comic.title, "Paper Boat")
        XCTAssertEqual(manifest.comic.languages, ["en", "hi"])
        XCTAssertEqual([manifest.comic.drawnPages, manifest.comic.pageCount], [4, 12])
        XCTAssertFalse(manifest.comic.webOnly)
        XCTAssertTrue(manifest.opens(page.name))
        XCTAssertNil(try OwnComicManifest(answer: Fixture.answer(v: 2, urls: [:])), "A later form is no failure.")
        for bad in ["", "[]", #"{"v":1}"#, #"{"v":"1"}"#, "<html>"] {
            XCTAssertThrowsError(try OwnComicManifest(answer: Data(bad.utf8)), bad)
        }
    }

    func testReportsAreTakenOnlyWhereTheAnswerSaysSo() throws {
        func takesReports(_ reports: Any?) throws -> Bool {
            try XCTUnwrap(OwnComicManifest(answer: Fixture.answer(reports: reports, urls: [:]))).takesReports
        }
        XCTAssertFalse(try takesReports(nil))
        XCTAssertTrue(try takesReports(true))
        XCTAssertFalse(try takesReports(false))
        XCTAssertFalse(try takesReports("soon"), "An odd value offers nothing and costs nothing.")
    }

    func testOnlySignedLinksOfTheComicsStorageAreUsed() throws {
        let good = Fixture.link(page)
        let refused = [
            good.replacingOccurrences(of: "https:", with: "http:"),
            good.replacingOccurrences(of: "supabase.co", with: "example.test"),
            good.replacingOccurrences(of: "https://", with: "https://someone@"),
            good.replacingOccurrences(of: ".co/", with: ".co:8443/"),
            good.replacingOccurrences(of: "/object/sign/", with: "/object/public/"),
            good.replacingOccurrences(of: "?token=round-1", with: ""),
            good.replacingOccurrences(of: "round-1", with: ""),
            "", "a picture"
        ]
        for link in refused {
            let manifest = try XCTUnwrap(OwnComicManifest(answer: Fixture.answer(urls: [page.name: link])))
            XCTAssertFalse(manifest.opens(page.name), link)
        }
        XCTAssertEqual(OwnComicManifest.link(good)?.absoluteString, good)
    }

    func testAFileHasOnlyTheNamesTheServerGives() {
        for name in [
            "pub/1234567890123456789012/page-1.webp", "pub/own0123/page-1.webp", "pub/\(Fixture.key)/../page.webp",
            "pub/\(Fixture.key)/page 1.webp", "pub/\(Fixture.key)/page-1.svg", "u/\(Fixture.key)/page-1.webp",
            "pub/\(Fixture.key)/voice.wav", "pub/\(Fixture.key)/page-1.webp\n", ""
        ] { XCTAssertNil(OwnComicFile(name), name) }
        XCTAssertEqual(page.address.absoluteString, "dreamstream-own:///" + page.name)
        XCTAssertEqual(OwnComicFile(address: page.address), page)
        XCTAssertNil(OwnComicFile(address: ComicCatalogAPI.origin.appendingPathComponent(page.name)))
        XCTAssertEqual(page.key[...], Fixture.key[...])
        XCTAssertTrue(Fixture.recording(1).isRecording)
        XCTAssertFalse(page.isRecording)
    }

    func testALinkIsNeverPrinted() throws {
        let manifest = try Fixture.manifest()
        let links = OwnComicLinks(manifest, since: .now)
        var words = ""
        dump(links, to: &words)
        dump(manifest.urls, to: &words)
        XCTAssertFalse((words + "\(links)").contains("token="))
    }

    // MARK: Links

    func testLinksAreUsedForTwoMinutes() throws {
        let start = ContinuousClock.now
        var links = OwnComicLinks(try Fixture.manifest(files: [page]), since: start)
        func link(after seconds: Double) -> String? {
            links.link(to: page, at: start.advanced(by: .seconds(seconds)))?.value.absoluteString
        }
        XCTAssertEqual(link(after: 0), Fixture.link(page))
        XCTAssertEqual(link(after: 119), Fixture.link(page))
        XCTAssertNil(link(after: 121))
        // The clock has gone on while the device slept.
        XCTAssertNil(link(after: 8 * 3600))
        XCTAssertNil(links.link(to: Fixture.file(9), at: start), "It did not come with this answer.")
        links.refuse(page)
        XCTAssertNil(link(after: 1))
    }

    func testOnlyARefusalByTheStorageIsHeldAgainstALink() {
        XCTAssertEqual([200, 400, 401, 403, 404, 408, 429, 500, 503].filter(OwnComicLinks.isRefusal), [400, 401, 403, 404])
    }

    // MARK: The permit

    func testAPermitIsSpentOnceAndLapses() {
        let clock = HandClock()
        let permit = OwnReadingPermit(now: { clock.now })
        permit.show([page])
        XCTAssertFalse(permit.take(for: page), "Nobody has done anything.")
        permit.give()
        XCTAssertFalse(permit.take(for: Fixture.file(2)), "It is only made ready.")
        XCTAssertTrue(permit.take(for: page))
        XCTAssertFalse(permit.take(for: page))
        permit.give()
        clock.move(by: 29)
        XCTAssertTrue(permit.take(for: page))
        permit.give()
        clock.move(by: 31)
        XCTAssertFalse(permit.take(for: page))
        permit.give()
        permit.give()
        XCTAssertTrue(permit.take(for: page))
        XCTAssertFalse(permit.take(for: page), "Two in a row are one.")
    }

    // MARK: Outcomes

    func testWhatAFailureMeans() {
        let cases: [(any Error, OwnComicOutcome)] = [
            (APIFailure(status: 400, code: "BAD_REQUEST"), .refused), (APIFailure(status: 403), .refused),
            (APIFailure(status: 401), .signedOut), (AccountKeeper.Ending.signedOut, .signedOut),
            (APIFailure(status: 404, code: "NOT_FOUND"), .notFound), (APIFailure(status: 404), .olderServer),
            (APIFailure(status: 404, code: "SOMETHING"), .olderServer),
            (APIFailure(status: 429, code: "RATE_LIMITED"), .failed), (APIFailure(status: 500), .failed),
            (APIFailure(status: 503, code: "backend_starting"), .failed), (URLError(.timedOut), .failed),
            (URLError(.networkConnectionLost), .failed), (URLError(.notConnectedToInternet), .offline),
            (OwnComicManifest.Unreadable(), .failed)
        ]
        for (error, outcome) in cases { XCTAssertEqual(OwnComicOutcome(error), outcome, "\(error)") }
    }

    func testWhatTheAppDoesWithEachOutcome() {
        let table: [(OwnComicOutcome, opening: OwnComicOutcome.Step, studio: OwnComicOutcome.Step,
                     renewal: OwnComicOutcome.Step)] = [
            (.readable, .show, .show, .show),
            (.webOnly, .openStudio, .decline, .keep),
            (.empty, .showEmpty, .decline, .showEmpty),
            (.refused, .openStudio, .decline, .failPart),
            (.signedOut, .leave, .decline, .leave),
            (.notFound, .openStudio, .decline, .sayGone),
            (.olderServer, .openStudio, .declineForGood, .failPart),
            (.failed, .sayFailed, .decline, .failPart),
            (.offline, .sayOffline, .decline, .failPart)
        ]
        XCTAssertEqual(table.map(\.0), OwnComicOutcome.allCases)
        for row in table {
            XCTAssertEqual(row.0.step(at: .opening), row.opening, "\(row.0) when opening")
            XCTAssertEqual(row.0.step(at: .studio), row.studio, "\(row.0) for the Studio")
            XCTAssertEqual(row.0.step(at: .renewal), row.renewal, "\(row.0) while it is open")
        }
    }

    // MARK: Asking

    private func route(_ steps: ScriptedTransport.Step...) -> ScriptedTransport.Route {
        .init(host: DreamStreamHosts.apiHost, path: "/api/comic/projects/\(Fixture.comicID)/reading", steps: steps)
    }

    private func refresh(_ steps: ScriptedTransport.Step...) -> ScriptedTransport.Route {
        .init(method: "POST", host: AccountFixture.service, path: AccountFixture.refreshRoute, steps: steps)
    }

    private func answered(_ body: Data) -> ScriptedTransport.Step {
        .respond(200, json: String(decoding: body, as: UTF8.self))
    }

    private let comic = UUID(uuidString: OwnComicFixture.comicID)!

    func testAComicIsAskedForAsItsOwner() async throws {
        let transport = KeptRequestsTransport([route(answered(Fixture.answer(urls: [:])))])
        let api = AccountFixture.api(transport, MemoryTokenStore(AccountFixture.tokens()))
        let manifest = try await api.ownComic(comic, of: AccountFixture.userID, policy: .safe)
        XCTAssertEqual(manifest?.comic.id, Fixture.comicID)
        _ = try await api.ownComic(comic, of: AccountFixture.userID, audio: "zh-Hant", policy: .once)
        XCTAssertEqual(transport.requests.map { $0.url?.query }, [nil, "audio=zh-Hant"])
        XCTAssertEqual(transport.requests.map(\.httpMethod), ["GET", "GET"])
        XCTAssertEqual(transport.requests.first?.value(forHTTPHeaderField: "Authorization"),
                       "Bearer \(AccountFixture.accessToken())")
    }

    func testAnotherComicsAnswerIsNotUsed() async {
        let other = Fixture.answer(id: "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee", urls: [:])
        let api = AccountFixture.api(KeptRequestsTransport([route(answered(other))]),
                                     MemoryTokenStore(AccountFixture.tokens()))
        let error = await thrown { try await api.ownComic(self.comic, of: AccountFixture.userID, policy: .once) }
        XCTAssertEqual(error as? OwnComicManifest.Unreadable, OwnComicManifest.Unreadable())
    }

    func testOnlyTheFirstOpeningIsAskedAgainQuietly() async throws {
        let body = answered(Fixture.answer(urls: [:]))
        let waking = KeptRequestsTransport([route(.respond(503), .fail(.timedOut), body)])
        let manifest = try await AccountFixture.api(waking, MemoryTokenStore(AccountFixture.tokens()))
            .ownComic(comic, of: AccountFixture.userID, policy: .safe)
        XCTAssertNotNil(manifest)
        XCTAssertEqual(waking.requests.count, 3)

        for step in [ScriptedTransport.Step.respond(503), .respond(429), .fail(.timedOut)] {
            let busy = KeptRequestsTransport([route(step, body)])
            let api = AccountFixture.api(busy, MemoryTokenStore(AccountFixture.tokens()))
            let error = await thrown { try await api.ownComic(self.comic, of: AccountFixture.userID, policy: .once) }
            XCTAssertEqual(error.map(OwnComicOutcome.init), .failed)
            XCTAssertEqual(busy.requests.count, 1)
        }
    }

    func testTheWaitBetweenTriesCanEndWithTheConnection() async {
        let transport = KeptRequestsTransport([route(.respond(503))])
        let api = AccountFixture.api(transport, MemoryTokenStore(AccountFixture.tokens()))
        let error = await thrown {
            try await api.ownComic(self.comic, of: AccountFixture.userID, policy: .safe) { _ in
                throw URLError(.notConnectedToInternet)
            }
        }
        XCTAssertEqual(error.map(OwnComicOutcome.init), .offline)
        XCTAssertEqual(transport.requests.count, 1)
    }

    func testARefusedRequestIsAskedAgainOnlyWithARenewedSession() async throws {
        let transport = KeptRequestsTransport([
            route(.respond(401, json: "{}"), answered(Fixture.answer(urls: [:]))),
            refresh(.respond(200, json: AccountFixture.sessionJSON()))
        ])
        let manifest = try await AccountFixture.api(transport, MemoryTokenStore(AccountFixture.tokens()))
            .ownComic(comic, of: AccountFixture.userID, policy: .once)
        XCTAssertNotNil(manifest)
        XCTAssertEqual(transport.requests.map(\.httpMethod), ["GET", "POST", "GET"])
    }

    func testAnEndedSessionAndSomebodyElsesGiveNoAnswer() async {
        let ended = KeptRequestsTransport([
            route(.respond(401, json: "{}")),
            refresh(.respond(400, json: #"{"error_code":"refresh_token_not_found"}"#))
        ])
        let store = MemoryTokenStore(AccountFixture.tokens())
        let error = await thrown {
            try await AccountFixture.api(ended, store).ownComic(self.comic, of: AccountFixture.userID, policy: .safe)
        }
        XCTAssertEqual(error as? AccountKeeper.Ending, .signedOut)

        let transport = KeptRequestsTransport([route(answered(Fixture.answer(urls: [:])))])
        let api = AccountFixture.api(transport, MemoryTokenStore(AccountFixture.tokens()))
        let other = await thrown {
            try await api.ownComic(self.comic, of: "99999999-2222-4333-8444-555555555555", policy: .safe)
        }
        XCTAssertEqual(other as? AccountKeeper.Ending, .signedOut)
        XCTAssertTrue(transport.requests.isEmpty)
    }
}
#endif
