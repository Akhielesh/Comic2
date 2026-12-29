#if DEBUG
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import ComicKit

/// The usage a person has left: who is asked what, how the answer is read, and the words for each payer.
final class AccountUsageTests: XCTestCase {
    private typealias Fixture = AccountFixture
    private let utc = TimeZone(identifier: "UTC")!

    private static let answer = """
    {"enabled":true,"governed":true,"pctUsed":38,"pctLeft":62,"exhausted":false,"crossed":[30],"resetsAt":null,
     "friendlyUnits":{"standardPages":95,"draftPages":120,"pctPerStandardPage":0.65,
                      "label":"about 95 standard comic pages left"},
     "usePlatformAllowance":true,"byokFallbackMode":"ask","byokAvailable":false}
    """

    private func caps(_ facts: String = "") -> ScriptedTransport.Route {
        .init(host: DreamStreamHosts.apiHost, path: "/api/comic/caps",
              steps: [.respond(200, json: #"{"caps":{"plan":"free"\#(facts)}}"#)])
    }

    private func allowance(_ steps: ScriptedTransport.Step...) -> ScriptedTransport.Route {
        .init(host: DreamStreamHosts.apiHost, path: "/api/usage/allowance", steps: steps)
    }

    private func usage(_ json: String, caps facts: String = "") async throws -> UsageStanding {
        let transport = KeptRequestsTransport([caps(facts), allowance(.respond(200, json: json))])
        return try await Fixture.api(transport, MemoryTokenStore(Fixture.tokens())).usage()
    }

    private func left(_ json: String) async throws -> UsageLeft? {
        guard case .left(let left, _) = try await usage(json) else { return nil }
        return left
    }

    // MARK: Requests

    func testAPersonOnTheAllowanceIsAskedWhoPaysAndThenHowMuchIsLeft() async throws {
        let transport = KeptRequestsTransport([caps(), allowance(.respond(200, json: Self.answer))])
        let standing = try await Fixture.api(transport, MemoryTokenStore(Fixture.tokens())).usage()
        XCTAssertEqual(standing, .left(UsageLeft(percent: 62, pages: UsagePages(standard: 95, draft: 120)),
                                       isYoung: false))
        XCTAssertEqual(transport.requests.compactMap(\.url?.absoluteString), [
            "https://dreamstreamstudio.ai/api/comic/caps", "https://dreamstreamstudio.ai/api/usage/allowance"
        ])
        for sent in transport.requests {
            XCTAssertEqual(sent.httpMethod ?? "GET", "GET")
            XCTAssertNil(sent.httpBody)
            XCTAssertNil(sent.value(forHTTPHeaderField: "Origin"))
            XCTAssertEqual(sent.value(forHTTPHeaderField: "Authorization"), "Bearer \(Fixture.accessToken())")
        }
    }

    func testNobodyElseIsAskedForAFigure() async throws {
        let payers: [(String, UsageStanding)] = [
            (#","admin":true"#, .onTheWeb),
            (#","byok":true"#, .ownKey),
            (#","byok":true,"admin":true"#, .ownKey),
            (#","byok":true,"youngCreator":true"#, .ownKey)
        ]
        for (facts, expected) in payers {
            let transport = KeptRequestsTransport([caps(facts), allowance(.respond(200, json: Self.answer))])
            let standing = try await Fixture.api(transport, MemoryTokenStore(Fixture.tokens())).usage()
            XCTAssertEqual(standing, expected, facts)
            XCTAssertEqual(transport.requests.map(\.url?.path), ["/api/comic/caps"], facts)
        }
    }

    func testAWakingServerIsAskedAgainQuietly() async throws {
        let transport = KeptRequestsTransport([
            caps(), allowance(.respond(503), .fail(.timedOut), .respond(200, json: Self.answer))
        ])
        let standing = try await Fixture.api(transport, MemoryTokenStore(Fixture.tokens())).usage()
        XCTAssertEqual(UsageWords(standing).figure, "62%")
        XCTAssertEqual(transport.requests.count, 4)
    }

    func testAFailedReadIsAFailureAndAnEndedSessionIsToldApart() async {
        let refused = KeptRequestsTransport([caps(), allowance(.respond(500, json: "{}"))])
        let failure = await thrown {
            try await Fixture.api(refused, MemoryTokenStore(Fixture.tokens())).usage()
        }
        XCTAssertEqual((failure as? APIFailure)?.status, 500)

        let gone = #"{"code":403,"error_code":"session_not_found","msg":"Session not found"}"#
        let ended = KeptRequestsTransport([
            .init(host: DreamStreamHosts.apiHost, path: "/api/comic/caps", steps: [.respond(401, json: "{}")]),
            .init(method: "POST", host: Fixture.service, path: Fixture.refreshRoute, steps: [.respond(403, json: gone)])
        ])
        let ending = await thrown { try await Fixture.api(ended, MemoryTokenStore(Fixture.tokens())).usage() }
        XCTAssertEqual(ending as? AccountKeeper.Ending, .signedOut)
    }

    // MARK: Reading the answer, as the web does

    func testTheShareIsReadAsTheWebReadsIt() async throws {
        let cases: [(String, Double)] = [
            (#"{"pctLeft":25}"#, 25),
            (#"{"pctUsed":62.3}"#, 37.7),
            (#"{"pctUsed":140}"#, 0),
            (#"{"pctLeft":-3}"#, 0),
            (#"{"pctUsed":10,"pctLeft":90,"exhausted":true}"#, 0),
            (#"{"pctUsed":100,"pctLeft":4}"#, 0),
            (#"{"pctUsed":"lots","pctLeft":140}"#, 100)
        ]
        for (json, percent) in cases {
            let read = try await left(json)
            XCTAssertEqual(try XCTUnwrap(read).percent, percent, accuracy: 0.0001, json)
        }
    }

    func testAnAnswerWithoutAShareIsNoAnswer() async {
        // The last one is what the server sends when it could not read the usage: its 100 percent is not true.
        for json in ["[]", "{}", #"{"pctUsed":"lots"}"#,
                     #"{"enabled":false,"governed":true,"pctUsed":0,"pctLeft":100,"exhausted":false}"#] {
            let error = await thrown { try await self.usage(json) }
            XCTAssertTrue(error is DecodingError, json)
        }
    }

    func testAnAccountWithoutALimitHasNoFigure() async throws {
        // Not enabled and not governed is what the server sends while it counts nobody's usage: an answer, not a failure.
        for enabled in [true, false] {
            let json = #"{"enabled":\#(enabled),"governed":false,"pctUsed":0,"pctLeft":100,"exhausted":false}"#
            let standing = try await usage(json)
            XCTAssertEqual(standing, .noLimit(isYoung: false), json)
            let words = UsageWords(standing)
            XCTAssertEqual([words.title, words.figure], ["Usage", nil])
            XCTAssertNil(words.fill)
            XCTAssertEqual(words.lines, ["Your account has no usage limit."])
            let young = try await usage(json, caps: #","youngCreator":true"#)
            XCTAssertEqual(young, .noLimit(isYoung: true), json)
        }
    }

    func testNoAmountInTheAnswerReachesTheWords() async throws {
        let json = """
        {"enabled":true,"governed":true,"pctUsed":38,"pctLeft":62,"capUsd":17,"usedUsd":6.46,"credits":1054,
         "resetsAt":"$17.00","friendlyUnits":{"standardPages":95,"draftPages":120,"label":"$10.54 of credits left"}}
        """
        for facts in ["", #","youngCreator":true"#] {
            let words = UsageWords(try await usage(json, caps: facts))
            let shown = [words.pageTitle, words.title, words.figure, words.note, words.announcement]
                .compactMap { $0 } + words.lines
            for text in shown {
                for never in ["$", "17", "6.46", "1054", "10.54", "credit", "USD"] {
                    XCTAssertFalse(text.localizedCaseInsensitiveContains(never), text)
                }
            }
            XCTAssertEqual(words.lines, ["About 95 standard comic pages left"])
        }
    }

    // MARK: Words

    func testTheFigureIsRoundedAsOnTheWeb() {
        let cases: [(Double, String)] = [
            (100, "100%"), (99.9, "99%"), (62, "62%"), (38.9, "38%"), (1, "1%"), (0.9, "<1%"), (0.4, "<1%"),
            (0, "0%"), (-1, "0%"), (.nan, "0%"), (.infinity, "0%")
        ]
        for (left, figure) in cases { XCTAssertEqual(UsageWords.percent(left), figure) }
    }

    func testAGrownUpsWords() {
        let words = UsageWords(.left(UsageLeft(percent: 62), isYoung: false))
        XCTAssertEqual([words.pageTitle, words.title, words.figure], ["Usage", "Usage left", "62%"])
        XCTAssertEqual(words.fill, 0.62)
        XCTAssertEqual(words.lines, [])
        XCTAssertEqual(words.note, "Shared across every studio — chat, comics and more.")
        XCTAssertEqual(words.announcement, "Usage updated")

        let none = UsageWords(.left(UsageLeft(percent: 0, pages: UsagePages(standard: 0, draft: 0)), isYoung: false))
        XCTAssertEqual([none.title, none.figure], ["Usage left", "0%"])
        XCTAssertEqual(none.fill, 0)
        XCTAssertEqual(none.lines, [])
    }

    func testAYoungCreatorsWords() {
        let words = UsageWords(.left(UsageLeft(percent: 62), isYoung: true))
        XCTAssertEqual([words.pageTitle, words.title, words.figure], ["Drawing time", "Drawing time left", "62%"])
        XCTAssertEqual(words.lines, [])
        XCTAssertNil(words.note)
        XCTAssertEqual(words.announcement, "Drawing time updated")

        let sliver = UsageWords(.left(UsageLeft(percent: 0.4), isYoung: true))
        XCTAssertEqual([sliver.title, sliver.figure], ["Drawing time left", "<1%"])
        XCTAssertEqual(sliver.fill, 0.02, "It is not used up yet, and the gauge says so.")

        let none = UsageWords(.left(UsageLeft(percent: 0), isYoung: true))
        XCTAssertEqual([none.title, none.figure], ["Drawing time is used up", nil])
        XCTAssertEqual(none.fill, 0)
        XCTAssertEqual(none.lines, ["Ask a grown-up for more"])
    }

    func testTheWordsWithoutAFigure() {
        let key = UsageWords(.ownKey)
        XCTAssertEqual([key.title, key.figure], ["Your own key pays for drawings", nil])
        XCTAssertEqual(key.lines, [key.title], "The page says it too.")
        let admin = UsageWords(.onTheWeb)
        XCTAssertEqual([admin.title, admin.figure], ["See usage on the web", nil])
        XCTAssertEqual(admin.lines, [])
        let unknown = UsageWords(nil)
        XCTAssertEqual([unknown.pageTitle, unknown.title, unknown.figure], ["Usage", "Usage", nil])
        for words in [key, admin, unknown] { XCTAssertNil(words.fill) }
    }

    func testThePagesAreTheServersSentence() {
        func line(_ standard: Int, _ draft: Int) -> [String] {
            UsageWords(.left(UsageLeft(percent: 5, pages: UsagePages(standard: standard, draft: draft)),
                             isYoung: false)).lines
        }
        XCTAssertEqual(line(150, 190), ["About 150 standard comic pages left"])
        XCTAssertEqual(line(1, 2), ["About 1 standard comic page left"])
        XCTAssertEqual(line(0, 2), ["Enough for about 2 draft pages"])
        XCTAssertEqual(line(0, 1), ["Enough for about 1 draft page"])
        XCTAssertEqual(line(0, 0), ["A little left for chat and small edits"])
    }

    func testTheDayItComesBackIsThePersonsOwn() async throws {
        let read = try await left(#"{"pctLeft":0,"resetsAt":"2027-01-01T00:00:00.000Z"}"#)
        let monthly = UsageStanding.left(try XCTUnwrap(read), isYoung: true)
        XCTAssertEqual(UsageWords(monthly, timeZone: utc).lines, ["Ask a grown-up for more", "It comes back on Jan 1."])
        let losAngeles = try XCTUnwrap(TimeZone(identifier: "America/Los_Angeles"))
        XCTAssertEqual(UsageWords(monthly, timeZone: losAngeles).lines.last, "It comes back on Dec 31.")
    }

    func testHowOldTheValueIs() {
        let read = Fixture.now
        let words = UsageWords(.left(UsageLeft(percent: 62), isYoung: false))
        let ages: [(TimeInterval, String, String)] = [
            (-5, "Updated just now", "62%"),
            (59, "Updated just now", "62%"),
            (60, "Updated 1 minute ago", "62%, updated 1 minute ago"),
            (150, "Updated 2 minutes ago", "62%, updated 2 minutes ago"),
            (3_600, "Updated 1 hour ago", "62%, updated 1 hour ago"),
            (50 * 3_600, "Updated 2 days ago", "62%, updated 2 days ago")
        ]
        for (seconds, updated, row) in ages {
            let now = read.addingTimeInterval(seconds)
            XCTAssertEqual(UsageWords.updated(read, now: now), updated)
            XCTAssertEqual(words.rowValue(readAt: read, now: now), row)
        }
        XCTAssertEqual(words.spokenValue(readAt: read, now: read.addingTimeInterval(120)), "62%, updated 2 minutes ago")
        let sliver = UsageWords(.left(UsageLeft(percent: 0.4), isYoung: false))
        XCTAssertEqual(sliver.spokenValue(readAt: read, now: read), "less than 1%, updated just now")
        let none = UsageWords(.left(UsageLeft(percent: 0), isYoung: true))
        XCTAssertEqual(none.spokenValue(readAt: read, now: read), "updated just now")
        XCTAssertNil(none.rowValue(readAt: read, now: read.addingTimeInterval(600)))
        XCTAssertNil(UsageWords(nil).rowValue(readAt: nil, now: read))
    }

    func testWhyThereIsNoNewValue() {
        XCTAssertEqual(UsageWords.problem(hasValue: true, isOffline: false), "Couldn’t update.")
        XCTAssertEqual(UsageWords.problem(hasValue: false, isOffline: false), "Couldn’t read your usage just now.")
        XCTAssertEqual(UsageWords.problem(hasValue: true, isOffline: true), "You’re offline. Connect to update.")
        XCTAssertEqual(UsageWords.problem(hasValue: false, isOffline: true), "You’re offline. Connect and try again.")
    }

    // MARK: What is remembered

    func testAFailedReadKeepsTheLastValueAndItsTime() {
        let value = UsageStanding.left(UsageLeft(percent: 62), isYoung: false)
        var memory = UsageMemory(person: "mira")
        memory.take(nil, for: "mira", at: Fixture.now)
        XCTAssertTrue(memory.hasFailed)
        XCTAssertNil(memory.standing, "Never a made-up 0%.")

        memory.take(value, for: "mira", at: Fixture.now)
        XCTAssertFalse(memory.hasFailed)
        memory.take(nil, for: "mira", at: Fixture.now.addingTimeInterval(120))
        XCTAssertTrue(memory.hasFailed)
        XCTAssertEqual(memory.standing, value)
        XCTAssertEqual(memory.readAt, Fixture.now, "Its age is still the age of what is shown.")
    }

    func testAnAnswerForSomebodyElseIsDropped() {
        var memory = UsageMemory(person: "theo")
        memory.take(.onTheWeb, for: "mira", at: Fixture.now)
        XCTAssertEqual(memory, UsageMemory(person: "theo"))
        var nobody = UsageMemory()
        nobody.take(.onTheWeb, for: "mira", at: Fixture.now)
        XCTAssertEqual(nobody, UsageMemory())
    }

    func testWhenItIsReadAgain() {
        var memory = UsageMemory(person: "mira")
        for moment in UsageMoment.allCases { XCTAssertTrue(memory.isDue(moment, now: Fixture.now)) }
        memory.take(.ownKey, for: "mira", at: Fixture.now)
        let due: [(UsageMoment, TimeInterval, Bool)] = [
            (.asked, 0, true), (.opened, 29, false), (.opened, 30, true), (.cameBack, 59, false), (.cameBack, 60, true),
            // The device's clock was set back.
            (.cameBack, -1, true)
        ]
        for (moment, seconds, isDue) in due {
            XCTAssertEqual(memory.isDue(moment, now: Fixture.now.addingTimeInterval(seconds)), isDue, "\(moment) \(seconds)")
        }
        memory.take(nil, for: "mira", at: Fixture.now)
        XCTAssertTrue(memory.isDue(.opened, now: Fixture.now), "A failed read is still owed.")
    }
}
#endif
