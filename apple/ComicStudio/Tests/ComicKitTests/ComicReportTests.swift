#if DEBUG
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import ComicKit

/// Report this comic: the reasons, what is sent, and what is said when it was not.
final class ComicReportTests: XCTestCase {
    private typealias Fixture = AccountFixture
    private let slug = LibrarySamples.slug(1)
    private let submission = UUID(uuidString: "3F2504E0-4F89-41D3-9A0C-0305E82C3301")!

    private var path: String { "/api/comic/public/s/\(slug)/report" }

    private func report(_ slug: String? = nil, page: Int? = 4, isAboutPage: Bool = true,
                        note: String = "") -> ComicReport {
        ComicReport(subject: ReportSubject(slug: slug ?? self.slug, title: "A Quiet Tide", page: page),
                    reason: .realPerson, isAboutPage: isAboutPage, note: note)
    }

    private func route(_ path: String, _ steps: ScriptedTransport.Step...) -> ScriptedTransport.Route {
        .init(method: "POST", host: DreamStreamHosts.apiHost, path: path, steps: steps)
    }

    private func send(_ report: ComicReport, over transport: KeptRequestsTransport,
                      keeper: AccountKeeper? = nil) async throws {
        try await ComicReportClient(transport: transport, keeper: keeper)
            .send(report, check: Redacted("check-1"), submission: submission)
    }

    func testTheReasonsAreTheWebsInItsOrder() {
        XCTAssertEqual(ReportReason.allCases.map(\.rawValue), ["sexual", "violent", "hateful", "self_harm",
                                                                "real_person", "copyright", "other"])
        XCTAssertEqual(ReportReason.allCases.map(\.title), [
            "Sexual content or nudity", "Graphic violence or gore", "Hate or harassment", "Self-harm",
            "Shows a real person badly", "Copies someone else’s work", "Something else"
        ])
    }

    func testASignedOutReportCarriesTheCheckAndNoSession() async throws {
        let transport = KeptRequestsTransport([route(path, .respond(202, json: #"{"ok":true}"#))])
        try await send(report(note: "  The third panel.\n"), over: transport)
        let sent = try XCTUnwrap(transport.requests.first)
        XCTAssertEqual(sent.httpMethod, "POST")
        XCTAssertEqual(sent.sentJSON, ["reason": "real_person", "pageN": 4, "note": "The third panel.",
                                       "turnstileToken": "check-1"])
        XCTAssertNil(sent.value(forHTTPHeaderField: "Authorization"))
        XCTAssertEqual(sent.value(forHTTPHeaderField: "Content-Type"), "application/json")
    }

    func testOnlyWhatThePersonGaveIsSent() async throws {
        let transport = KeptRequestsTransport([route(path, .respond(202, json: #"{"ok":true}"#))])
        try await send(report(isAboutPage: false, note: " \n"), over: transport)
        try await send(report(page: 0), over: transport)
        XCTAssertEqual(transport.requests.map(\.sentJSON),
                       Array(repeating: ["reason": "real_person", "turnstileToken": "check-1"], count: 2))
        XCTAssertNil(ReportSubject(slug: slug, title: "A Quiet Tide", page: 501).page)
    }

    func testASignedInReportCarriesTheSession() async throws {
        let transport = KeptRequestsTransport([route(path, .respond(202, json: #"{"ok":true}"#))])
        let store = MemoryTokenStore(Fixture.tokens())
        try await send(report(), over: transport, keeper: Fixture.keeper(transport, store))
        XCTAssertEqual(transport.requests.first?.value(forHTTPHeaderField: "Authorization"),
                       "Bearer \(Fixture.accessToken())")
    }

    func testASessionThatIsOverOrOwesItsCodeDoesNotStopAReport() async throws {
        let over = KeptRequestsTransport([
            route(path, .respond(202, json: #"{"ok":true}"#)),
            .init(method: "POST", host: Fixture.service, path: Fixture.refreshRoute,
                  steps: [.respond(400, json: #"{"error_code":"refresh_token_not_found","msg":"Gone"}"#)])
        ])
        try await send(report(), over: over,
                       keeper: Fixture.keeper(over, MemoryTokenStore(Fixture.tokens(endsIn: -10))))
        let sent = try XCTUnwrap(over.requests.last)
        XCTAssertEqual(sent.url?.path, path)
        XCTAssertNil(sent.value(forHTTPHeaderField: "Authorization"))

        let owes = KeptRequestsTransport([route(path, .respond(202, json: #"{"ok":true}"#))])
        let tokens = Fixture.tokens(factors: [.init(id: "factor-1")])
        XCTAssertTrue(tokens.owesCode)
        try await send(report(), over: owes, keeper: Fixture.keeper(owes, MemoryTokenStore(tokens)))
        XCTAssertNil(owes.requests.first?.value(forHTTPHeaderField: "Authorization"))
    }

    func testAnOriginalsReportGoesToDreamStreamsFeedback() async throws {
        let feedback = "/api/telemetry/reports"
        let transport = KeptRequestsTransport([
            route(feedback, .respond(401, json: #"{"error":{"message":"Expired."}}"#),
                  .respond(201, json: #"{"id":"3f2504e0-4f89-41d3-9a0c-0305e82c3301"}"#)),
            .init(method: "POST", host: Fixture.service, path: Fixture.refreshRoute,
                  steps: [.respond(200, json: Fixture.sessionJSON())])
        ])
        let report = report("DSOriginalFox0001", note: "The third panel.")
        XCTAssertFalse(report.subject.needsPersonCheck)
        XCTAssertTrue(self.report().subject.needsPersonCheck)
        try await send(report, over: transport,
                       keeper: Fixture.keeper(transport, MemoryTokenStore(Fixture.tokens())))
        let sent = transport.requests.filter { $0.url?.path == feedback }
        XCTAssertEqual(sent.map { $0.value(forHTTPHeaderField: "Authorization") },
                       ["Bearer \(Fixture.accessToken())", "Bearer \(Fixture.accessToken(name: "two"))"])
        XCTAssertEqual(sent.last?.sentJSON, [
            "submissionId": "3f2504e0-4f89-41d3-9a0c-0305e82c3301", "kind": "feedback", "category": "Other",
            "comment": "About “A Quiet Tide”, page 4: Shows a real person badly. The third panel.",
            "images": [String]()
        ])
    }

    // MARK: A picture of the person's own comic

    private let comic = UUID(uuidString: AccountFixture.comicID)!
    private var picturePath: String { "/api/comic/projects/\(AccountFixture.comicID)/report-picture" }

    private func picture(_ id: String, number: Int = 0, hasPicture: Bool = true) -> OwnPicture? {
        OwnPicture(comic: comic, person: Fixture.userID, pageID: id, number: number, hasPicture: hasPicture)
    }

    private func pictureReport(_ picture: OwnPicture?, note: String = "") throws -> ComicReport {
        ComicReport(subject: ReportSubject(picture: try XCTUnwrap(picture), title: "Paper Boat"), reason: .violent,
                    isAboutPage: true, note: note)
    }

    func testAPictureReportSaysWhichPictureAndWhyAndNothingElse() async throws {
        let transport = KeptRequestsTransport([route(picturePath, .respond(202, json: #"{"ok":true}"#))])
        let api = Fixture.api(transport, MemoryTokenStore(Fixture.tokens()))
        try await api.reportPicture(pictureReport(picture("pg_b7", number: 5), note: " The left hand. \n"))
        try await api.reportPicture(pictureReport(picture("cover")))
        XCTAssertEqual(transport.requests.map(\.sentJSON), [
            ["target": ["kind": "page", "id": "pg_b7"], "reason": "violent", "note": "The left hand."],
            ["target": ["kind": "cover"], "reason": "violent"]
        ])
        let sent = try XCTUnwrap(transport.requests.first)
        XCTAssertEqual(sent.httpMethod, "POST")
        XCTAssertEqual(sent.value(forHTTPHeaderField: "Authorization"), "Bearer \(Fixture.accessToken())")
        XCTAssertEqual(sent.value(forHTTPHeaderField: "Content-Type"), "application/json")
    }

    func testOnlyADrawnPageAndTheCoverHaveAPictureToReport() throws {
        XCTAssertEqual(picture("pg_b7", number: 5)?.name, "Page 5")
        XCTAssertEqual(picture("cover")?.name, "Cover")
        XCTAssertNil(picture(RecapPage.id), "The story so far.")
        XCTAssertNil(picture(CastPage.id), "Meet the cast.")
        XCTAssertNil(picture("pg_b7", number: 5, hasPicture: false))
        XCTAssertNil(picture("pg_b7"), "A page without a number is none of the comic's.")
        XCTAssertNil(picture("pg/../b7", number: 5))
        let subject = try pictureReport(picture("pg_b7", number: 5)).subject
        XCTAssertFalse(subject.needsPersonCheck, "They are signed in.")
        XCTAssertNil(subject.page, "There is no page to choose.")
        XCTAssertFalse(subject.isOriginal)
    }

    func testAPictureReportIsSentOnceAndOnlyAsItsOwner() async throws {
        let report = try pictureReport(picture("pg_b7", number: 5))
        for step in [ScriptedTransport.Step.respond(503), .fail(.networkConnectionLost), .respond(404)] {
            let transport = KeptRequestsTransport([route(picturePath, step)])
            let error = await thrown {
                try await Fixture.api(transport, MemoryTokenStore(Fixture.tokens())).reportPicture(report)
            }
            XCTAssertEqual(error.flatMap(ReportProblem.from), .notSent)
            XCTAssertEqual(transport.requests.count, 1)
        }
        let transport = KeptRequestsTransport([])
        let theirs = OwnPicture(comic: comic, person: "somebody-else", pageID: "cover", number: 0, hasPicture: true)
        let error = await thrown {
            try await Fixture.api(transport, MemoryTokenStore(Fixture.tokens())).reportPicture(self.pictureReport(theirs))
        }
        XCTAssertNotNil(error as? AccountKeeper.Ending)
        XCTAssertTrue(transport.requests.isEmpty)
    }

    func testARefusedReportIsSentOnlyOnceAndSaysWhy() async {
        func problem(_ step: ScriptedTransport.Step) async -> ReportProblem? {
            let transport = KeptRequestsTransport([route(path, step)])
            let error = await thrown { try await self.send(self.report(), over: transport) }
            XCTAssertEqual(transport.requests.count, 1)
            return error.flatMap(ReportProblem.from)
        }
        let check = #"{"error":{"message":"Please complete the quick check.","code":"CAPTCHA"}}"#
        let refused = await problem(.respond(400, json: check))
        XCTAssertEqual(refused, .checkFailed)
        let busy = await problem(.respond(429, json: #"{"error":{"message":"Slow down.","code":"RATE_LIMITED"}}"#))
        XCTAssertEqual(busy, .tooMany)
        let waking = await problem(.respond(503))
        XCTAssertEqual(waking, .notSent)
        let offline = await problem(.fail(.notConnectedToInternet))
        XCTAssertEqual(offline, .offline)
        let dropped = await problem(.fail(.networkConnectionLost))
        XCTAssertEqual(dropped, .notSent)
        XCTAssertEqual(ReportProblem.from(SignInProblem.checkFailed), .checkFailed)
        XCTAssertNil(ReportProblem.from(CancellationError()))
        XCTAssertNil(ReportProblem.from(URLError(.cancelled)))
    }

    func testANoteStopsAtItsLimitWithoutCuttingACharacter() {
        let words = String(repeating: "a", count: 299)
        XCTAssertEqual(ComicReport.limited(words + "bc"), words + "b")
        XCTAssertEqual(ComicReport.limited(words + "🎈"), words, "a balloon counts as two")
        XCTAssertEqual(ComicReport.length(of: words + "🎈"), 301)
        XCTAssertEqual(report(note: words + "bc").note.count, 300)
    }
}
#endif
